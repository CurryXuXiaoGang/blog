"""The cap on image bytes read and not yet sent (design D38), over a real server and real sockets
where it is about a client that reads slowly or leaves.

Real PostgreSQL; the bucket is moto's, behind an endpoint that does not resolve (design D26).
"""

from __future__ import annotations

import asyncio
import socket
import uuid
from collections.abc import AsyncIterator, Callable
from typing import Any

import httpx
import pytest
import uvicorn
from fastapi import FastAPI
from sqlalchemy import update
from sqlalchemy.ext.asyncio import AsyncSession
from starlette.types import Message

from app.content.media.models import Media
from app.core.quota import ByteBudget, DailyByteCounter
from app.core.storage import StorageUnavailable
from tests.integration.admin_client import token
from tests.integration.test_media_serving import (
    _ADMIN_MEDIA,
    _NOW,
    _PUBLIC,
    BUCKET,
    _body,
    _Post,
    _upload,
    app,
    author,
    bucket,
    reader,
)

__all__ = ["app", "author", "bucket", "reader"]  # fixtures

# far more than the sockets below can hold, so a client that does not read leaves it unsent
_SIZE = 1024**2
_BYTES = bytes(range(256)) * (_SIZE // 256)


@pytest.fixture
async def image(
    app: FastAPI, author: httpx.AsyncClient, bucket: Any, db_session: AsyncSession
) -> tuple[uuid.UUID, str]:
    """A published image of `_SIZE` bytes: its id and its name in the public address."""
    media_id, name = await _upload(author)
    post = await _Post(author).create(_body(name))
    await post.publish()
    # the upload keeps small what it is given, so the large object is put there by hand
    bucket.put_object(Bucket=BUCKET, Key=f"media/{media_id.hex}.png", Body=_BYTES)
    await db_session.execute(update(Media).where(Media.id == media_id).values(size_bytes=_SIZE))
    await db_session.commit()
    return media_id, name


def _budget(app: FastAPI, wait_seconds: float) -> ByteBudget:
    """Room for exactly one of the image."""
    budget = app.state.reader_memory = ByteBudget(_SIZE, wait_seconds=wait_seconds)
    return budget


async def _until(condition: Callable[[], bool]) -> None:
    for _ in range(1000):  # about ten seconds
        if condition():
            return
        await asyncio.sleep(0.01)
    pytest.fail("waited too long")


@pytest.fixture
async def port(app: FastAPI, author: httpx.AsyncClient) -> AsyncIterator[int]:
    """The app behind uvicorn on the loopback address, with a send buffer too small to hide
    a client that does not read."""
    listening = socket.socket()
    listening.setsockopt(socket.SOL_SOCKET, socket.SO_SNDBUF, 4096)
    listening.bind(("127.0.0.1", 0))
    listening.listen()
    server = uvicorn.Server(
        uvicorn.Config(
            app, lifespan="off", log_config=None, access_log=False, timeout_graceful_shutdown=1
        )
    )
    serving = asyncio.create_task(server.serve(sockets=[listening]))
    await _until(lambda: server.started)
    yield listening.getsockname()[1]
    server.should_exit = True
    await serving


async def _stalled(port: int, path: str, cookie: str = "") -> socket.socket:
    """A client that has asked and reads nothing."""
    client = socket.socket()
    client.setsockopt(socket.SOL_SOCKET, socket.SO_RCVBUF, 4096)
    client.setblocking(False)
    loop = asyncio.get_running_loop()
    await loop.sock_connect(client, ("127.0.0.1", port))
    header = f"Cookie: {cookie}\r\n" if cookie else ""
    request = f"GET {path} HTTP/1.1\r\nHost: test\r\nConnection: close\r\n{header}\r\n"
    await loop.sock_sendall(client, request.encode())
    return client


async def _read_all(client: socket.socket) -> bytes:
    loop = asyncio.get_running_loop()
    received = bytearray()
    async with asyncio.timeout(20):
        while chunk := await loop.sock_recv(client, 65536):
            received += chunk
    client.close()
    return bytes(received)


@pytest.mark.parametrize("route", ["public", "author"])
async def test_在途字节__没读走就一直占着两个读取路由都排队超时503(
    app: FastAPI,
    author: httpx.AsyncClient,
    reader: httpx.AsyncClient,
    image: tuple[uuid.UUID, str],
    port: int,
    route: str,
) -> None:
    media_id, name = image
    budget = _budget(app, wait_seconds=0.2)
    traffic = app.state.reader_traffic = DailyByteCounter(10 * _SIZE)
    paths = {"public": f"{_PUBLIC}/{name}", "author": f"{_ADMIN_MEDIA}/{media_id}/content"}
    slow = await _stalled(port, paths[route], f"cx_access={token()}" if route == "author" else "")
    await _until(lambda: budget.used == _SIZE)
    # time enough for a server that hands the whole body over at once to have let go
    await asyncio.sleep(0.5)

    public = await reader.get(paths["public"])
    own = await author.get(paths["author"])

    for response, cache in ((public, "no-store"), (own, "private, no-store")):
        assert response.status_code == 503, response.status_code
        assert response.json()["message"] == "图片存储暂时不可用"
        assert response.json()["code"] == "storage_unavailable"
        assert response.headers["cache-control"] == cache
    assert budget.used == _SIZE
    # only what was read counts towards the day
    assert traffic.fits(10 * _SIZE - (_SIZE if route == "public" else 0), _NOW)
    assert not traffic.fits(10 * _SIZE - (_SIZE if route == "public" else 0) + 1, _NOW)

    slow.close()

    await _until(lambda: budget.used == 0)
    assert (await reader.get(paths["public"])).content == _BYTES


async def test_在途字节__排着队等到前一个发完就轮到(
    app: FastAPI, reader: httpx.AsyncClient, image: tuple[uuid.UUID, str], port: int
) -> None:
    _, name = image
    budget = _budget(app, wait_seconds=20)
    slow = await _stalled(port, f"{_PUBLIC}/{name}")
    await _until(lambda: budget.used == _SIZE)
    queued = asyncio.ensure_future(reader.get(f"{_PUBLIC}/{name}"))
    await asyncio.sleep(0.3)
    assert not queued.done()

    received = await _read_all(slow)

    assert received.partition(b"\r\n\r\n")[2] == _BYTES
    assert f"content-length: {_SIZE}".encode() in received.lower()
    response = await queued
    assert (response.status_code, response.content) == (200, _BYTES)
    assert budget.used == 0


@pytest.mark.parametrize("route", ["public", "author"])
async def test_在途字节__读桶之前就占住发完归还(
    app: FastAPI,
    author: httpx.AsyncClient,
    reader: httpx.AsyncClient,
    image: tuple[uuid.UUID, str],
    monkeypatch: pytest.MonkeyPatch,
    route: str,
) -> None:
    media_id, name = image
    budget = _budget(app, wait_seconds=0.2)
    held: list[int] = []
    real = app.state.storage.get

    async def get(key: str) -> bytes | None:
        held.append(budget.used)
        data: bytes | None = await real(key)
        return data

    monkeypatch.setattr(app.state.storage, "get", get)
    client, path = {
        "public": (reader, f"{_PUBLIC}/{name}"),
        "author": (author, f"{_ADMIN_MEDIA}/{media_id}/content"),
    }[route]

    for _ in range(2):
        assert (await client.get(path)).content == _BYTES
        assert budget.used == 0

    assert held == [_SIZE, _SIZE]


@pytest.mark.parametrize("failure", ["读桶出错", "对象不在", "读完时当日流量已满", "发送出错"])
async def test_在途字节__出错也归还(
    app: FastAPI,
    reader: httpx.AsyncClient,
    image: tuple[uuid.UUID, str],
    monkeypatch: pytest.MonkeyPatch,
    failure: str,
) -> None:
    _, name = image
    budget = _budget(app, wait_seconds=0.2)
    real = app.state.storage.get
    held: list[int] = []

    async def get(key: str) -> bytes | None:
        held.append(budget.used)
        if failure == "读桶出错":
            raise StorageUnavailable
        if failure == "对象不在":
            return None
        if failure == "读完时当日流量已满":
            app.state.reader_traffic.allow(_SIZE, _NOW)
        data: bytes | None = await real(key)
        return data

    monkeypatch.setattr(app.state.storage, "get", get)
    app.state.reader_traffic = DailyByteCounter(_SIZE)

    if failure == "发送出错":
        scope = {
            "type": "http",
            "asgi": {"version": "3.0", "spec_version": "2.4"},
            "http_version": "1.1",
            "method": "GET",
            "scheme": "http",
            "path": f"{_PUBLIC}/{name}",
            "raw_path": f"{_PUBLIC}/{name}".encode(),
            "query_string": b"",
            "root_path": "",
            "headers": [],
        }

        async def receive() -> Message:
            return {"type": "http.request", "body": b"", "more_body": False}

        async def send(message: Message) -> None:
            if message["type"] == "http.response.body":
                raise OSError("connection reset")

        with pytest.raises(OSError, match="connection reset"):
            await app(scope, receive, send)
    else:
        status = {"读桶出错": 503, "对象不在": 404, "读完时当日流量已满": 429}[failure]
        assert (await reader.get(f"{_PUBLIC}/{name}")).status_code == status

    assert held == [_SIZE]
    assert budget.used == 0


async def test_在途字节__304不占额度也不排队(
    app: FastAPI, reader: httpx.AsyncClient, image: tuple[uuid.UUID, str]
) -> None:
    media_id, name = image
    budget = _budget(app, wait_seconds=0.2)
    assert await budget.acquire(_SIZE)

    response = await reader.get(f"{_PUBLIC}/{name}", headers={"If-None-Match": f'"{media_id.hex}"'})

    assert response.status_code == 304
    assert budget.used == _SIZE


def test_在途字节__应用默认的上限与排队时长(app: FastAPI) -> None:
    budget = app.state.reader_memory
    assert (budget.limit, budget.wait_seconds) == (64 * 1024**2, 10)

"""The cap on image bytes read and not yet sent (design D38), and the places that uploads of
others take (update-guest-limits design D3); over a real server and real sockets where it is about
a client that is slow or leaves.

Real PostgreSQL; the bucket is moto's, behind an endpoint that does not resolve (design D26).
"""

from __future__ import annotations

import asyncio
import logging
import socket
import uuid
from collections.abc import AsyncIterator, Callable
from typing import Any

import httpx
import pytest
import uvicorn
from fastapi import FastAPI
from sqlalchemy import func, select, update
from sqlalchemy.ext.asyncio import AsyncSession
from starlette.types import Message

from app.content.media import router as media_router
from app.content.media.models import Media
from app.core.quota import ByteBudget, DailyByteCounter
from app.core.storage import StorageUnavailable
from tests.integration.admin_client import SITE, add_writer, same_app_client, token
from tests.integration.test_media_serving import (
    _ADMIN_MEDIA,
    _DATA,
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


# fake account ids of invited writers, one more than may upload at a time
_GUESTS = [f"90000000080{n}" for n in range(7)]
_BUSY = "另一张图片还在上传，请稍后重试"


class _StuckStorage:
    """Writes of the images in `stuck` do not end before `released`; the others go through."""

    def __init__(self, app: FastAPI) -> None:
        self.stuck: set[uuid.UUID] = set()
        self.writing: list[str] = []
        self.released = asyncio.Event()
        self._put = app.state.storage.put

    async def put(self, key: str, data: bytes, content_type: str) -> None:
        if any(media_id.hex in key for media_id in self.stuck):
            self.writing.append(key)
            await self.released.wait()
        await self._put(key, data, content_type)


@pytest.fixture
def storage(app: FastAPI, monkeypatch: pytest.MonkeyPatch) -> _StuckStorage:
    stuck = _StuckStorage(app)
    monkeypatch.setattr(app.state.storage, "put", stuck.put)
    return stuck


@pytest.fixture
async def guests(
    app: FastAPI, author: httpx.AsyncClient, db_session: AsyncSession
) -> AsyncIterator[list[httpx.AsyncClient]]:
    """Invited writers, each with a browser; the app is the one `author` keeps running."""
    for account in _GUESTS:
        await add_writer(db_session, account)
    clients = [same_app_client(app, sub=account) for account in _GUESTS]
    yield clients
    for client in clients:
        await client.aclose()


async def _put(
    client: httpx.AsyncClient, media_id: uuid.UUID | None = None, content: Any = _DATA
) -> httpx.Response:
    async with asyncio.timeout(10):
        return await client.put(f"{_ADMIN_MEDIA}/{media_id or uuid.uuid4()}", content=content)


def _start_stuck(client: httpx.AsyncClient, storage: _StuckStorage) -> asyncio.Task[httpx.Response]:
    media_id = uuid.uuid4()
    storage.stuck.add(media_id)
    return asyncio.create_task(_put(client, media_id))


def _uploading(app: FastAPI, account: str) -> bool:
    """Whether the account has its place; nothing is awaited, so nobody sees the question."""
    if app.state.upload_slots.enter(account):
        app.state.upload_slots.leave(account)
        return False
    return True


def _connections(app: FastAPI) -> int:
    used: int = app.state.session_factory.kw["bind"].pool.checkedout()
    return used


async def _images(session: AsyncSession) -> int:
    count = (await session.execute(select(func.count()).select_from(Media))).scalar_one()
    await session.rollback()
    return count


def _assert_busy(response: httpx.Response) -> None:
    assert response.status_code == 429, response.text
    assert response.json()["code"] == "upload_busy"
    assert response.json()["message"] == _BUSY
    assert response.headers["retry-after"] == "5"
    assert response.headers["cache-control"] == "private, no-store"


async def _six_stuck(
    app: FastAPI, guests: list[httpx.AsyncClient], storage: _StuckStorage
) -> list[asyncio.Task[httpx.Response]]:
    """Two uploads being processed, one of them writing, and four behind them."""
    uploads = [_start_stuck(client, storage) for client in guests[:6]]
    await _until(lambda: all(_uploading(app, account) for account in _GUESTS[:6]))
    await _until(lambda: bool(storage.writing) and _connections(app) >= 2)
    # time enough for the other four to ask for a connection, if they were going to
    await asyncio.sleep(0.5)
    return uploads


async def test_别人传图不挡住站长__站长不排在别人后面(
    app: FastAPI,
    author: httpx.AsyncClient,
    guests: list[httpx.AsyncClient],
    reader: httpx.AsyncClient,
    storage: _StuckStorage,
) -> None:
    uploads = await _six_stuck(app, guests, storage)
    # one writes to storage and one waits for its lock; the four in the queue hold none
    assert _connections(app) == 2

    async with asyncio.timeout(2):
        own, home = await asyncio.gather(_put(author), reader.get("/api/v1/posts"))

    assert (own.status_code, home.status_code) == (201, 200)
    assert not any(upload.done() for upload in uploads)
    assert len(storage.writing) == 1
    storage.released.set()
    assert [(await upload).status_code for upload in uploads] == [201] * 6


async def test_别人传图不挡住站长__合计六个第七个立即429且不留账号编号(
    app: FastAPI,
    guests: list[httpx.AsyncClient],
    storage: _StuckStorage,
    db_session: AsyncSession,
    caplog: pytest.LogCaptureFixture,
) -> None:
    uploads = await _six_stuck(app, guests, storage)
    caplog.set_level(logging.DEBUG)

    # the second refusal shows that the first gave back no place of somebody else's
    for _ in range(2):
        async with asyncio.timeout(2):
            _assert_busy(await _put(guests[6]))

    assert not any(account in caplog.text for account in _GUESTS)
    assert await _images(db_session) == 0
    storage.released.set()
    await asyncio.gather(*uploads)
    assert (await _put(guests[6])).status_code == 201


async def test_别人传图不挡住站长__同一个人同时传两张(
    app: FastAPI,
    guests: list[httpx.AsyncClient],
    storage: _StuckStorage,
    db_session: AsyncSession,
) -> None:
    first = _start_stuck(guests[0], storage)
    await _until(lambda: bool(storage.writing))

    for _ in range(2):
        _assert_busy(await _put(guests[0]))

    assert await _images(db_session) == 0
    storage.released.set()
    assert (await first).status_code == 201
    assert (await _put(guests[0])).status_code == 201


async def test_别人传图不挡住站长__站长同时传几张都不受限(
    app: FastAPI, author: httpx.AsyncClient
) -> None:
    for account in _GUESTS[:6]:
        assert app.state.upload_slots.enter(account)
    for _ in range(2):
        await app.state.image_work.acquire()

    responses = await asyncio.gather(*(_put(author) for _ in range(3)))

    assert [response.status_code for response in responses] == [201] * 3


async def _assert_all_given_back(app: FastAPI, client: httpx.AsyncClient) -> None:
    """The writer may upload again, and both places for processing are free."""
    assert (await _put(client)).status_code == 201
    async with asyncio.timeout(1):
        for _ in range(2):
            await app.state.image_work.acquire()
    for _ in range(2):
        app.state.image_work.release()


@pytest.mark.parametrize(
    ("error", "status"), [(StorageUnavailable(), 503), (RuntimeError("broken"), 500)]
)
async def test_别人传图不挡住站长__存储报错或程序抛异常后归还名额(
    app: FastAPI,
    guests: list[httpx.AsyncClient],
    monkeypatch: pytest.MonkeyPatch,
    error: Exception,
    status: int,
) -> None:
    async def put(*_: object) -> None:
        raise error

    with monkeypatch.context() as broken:
        broken.setattr(app.state.storage, "put", put)
        assert (await _put(guests[0])).status_code == status

    await _assert_all_given_back(app, guests[0])


class _WatchedTurns(asyncio.Semaphore):
    """Notes how many database connections are in use whenever a turn is given up."""

    def __init__(self, app: FastAPI) -> None:
        super().__init__(2)
        self._app = app
        self.connections: list[int] = []

    def release(self) -> None:
        self.connections.append(_connections(self._app))
        super().release()


@pytest.mark.parametrize(
    ("case", "status"), [("存储报错", 503), ("当天用完", 429), ("编号已用", 409), ("重复上传", 200)]
)
async def test_别人传图不挡住站长__没存成的先放开数据库再让出处理名额(
    app: FastAPI,
    author: httpx.AsyncClient,
    guests: list[httpx.AsyncClient],
    db_session: AsyncSession,
    monkeypatch: pytest.MonkeyPatch,
    case: str,
    status: int,
) -> None:
    media_id = uuid.uuid4()
    if case == "存储报错":

        async def put(*_: object) -> None:
            raise StorageUnavailable

        monkeypatch.setattr(app.state.storage, "put", put)
    elif case == "当天用完":
        db_session.add_all(
            Media(
                id=uuid.uuid4(),
                ext="png",
                width=1,
                height=1,
                size_bytes=1,
                created_at=_NOW,
                updated_at=_NOW,
                user_id=_GUESTS[0],
            )
            for _ in range(20)
        )
        await db_session.commit()
    else:
        first = author if case == "编号已用" else guests[0]
        assert (await _put(first, media_id)).status_code == 201
    turns = app.state.image_work = _WatchedTurns(app)

    response = await _put(guests[0], media_id)

    assert response.status_code == status, response.text
    assert turns.connections == [0]


@pytest.mark.parametrize("stage", ["读请求体", "排队", "写存储"])
async def test_别人传图不挡住站长__任务被取消后归还名额(
    app: FastAPI, guests: list[httpx.AsyncClient], storage: _StuckStorage, stage: str
) -> None:
    if stage == "读请求体":
        upload = asyncio.create_task(_put(guests[0], content=_endless()))
    elif stage == "排队":
        for _ in range(2):
            await app.state.image_work.acquire()
        upload = asyncio.create_task(_put(guests[0]))
    else:
        upload = _start_stuck(guests[0], storage)
        await _until(lambda: bool(storage.writing))
    await _until(lambda: _uploading(app, _GUESTS[0]))
    await asyncio.sleep(0.1)

    upload.cancel()
    await asyncio.wait([upload])

    assert upload.cancelled()
    if stage == "排队":
        for _ in range(2):
            app.state.image_work.release()
    await _assert_all_given_back(app, guests[0])


async def _endless() -> AsyncIterator[bytes]:
    yield _DATA[:20]
    await asyncio.Event().wait()


async def test_别人传图不挡住站长__一直没传完回408并归还名额(
    app: FastAPI, guests: list[httpx.AsyncClient], monkeypatch: pytest.MonkeyPatch
) -> None:
    assert media_router.UPLOAD_SECONDS == 60
    monkeypatch.setattr(media_router, "UPLOAD_SECONDS", 0.2)

    response = await _put(guests[0], content=_endless())

    assert response.status_code == 408, response.text
    assert response.json()["code"] == "upload_timeout"
    assert response.json()["message"] == "网速太慢，超时了"
    monkeypatch.undo()
    await _assert_all_given_back(app, guests[0])


async def test_别人传图不挡住站长__中途断开(
    app: FastAPI, guests: list[httpx.AsyncClient], port: int
) -> None:
    _, writer = await asyncio.open_connection("127.0.0.1", port)
    head = [
        f"PUT {_ADMIN_MEDIA}/{uuid.uuid4()} HTTP/1.1",
        "Host: test",
        f"Origin: {SITE}",
        f"Cookie: cx_access={token(sub=_GUESTS[0])}",
        f"Content-Length: {len(_DATA)}",
    ]
    writer.write("\r\n".join([*head, "", ""]).encode() + _DATA[:20])
    await writer.drain()
    await _until(lambda: _uploading(app, _GUESTS[0]))

    writer.close()

    await _until(lambda: not _uploading(app, _GUESTS[0]))
    await _assert_all_given_back(app, guests[0])


async def test_别人传图不挡住站长__被拒的大图读得到429(
    app: FastAPI, guests: list[httpx.AsyncClient], port: int
) -> None:
    """Straight to the server, over a connection that is kept: it drops what is still arriving and
    sends no reset."""
    assert app.state.upload_slots.enter(_GUESTS[0])

    for _ in range(10):
        async with httpx.AsyncClient(
            base_url=f"http://127.0.0.1:{port}", trust_env=False, headers=guests[0].headers
        ) as browser:
            _assert_busy(await _put(browser, content=bytes(5 * 1024**2)))

"""The cap on image bytes read and not yet sent (design D38), and the places and turns that
uploads, deletes and restores of others take (update-guest-limits design D3, D6, D11); over a real
server and real sockets where it is about a client that is slow or leaves.

Real PostgreSQL; the bucket is moto's, behind an endpoint that does not resolve (design D26).
"""

from __future__ import annotations

import asyncio
import logging
import socket
import threading
import uuid
from collections.abc import AsyncIterator, Callable, Iterator
from functools import partial
from typing import Any, Literal

import httpx
import pytest
import uvicorn
from fastapi import FastAPI
from sqlalchemy import func, select, update
from sqlalchemy.ext.asyncio import AsyncSession
from starlette.datastructures import State
from starlette.types import Message

from app.content.media import changes
from app.content.media import router as media_router
from app.content.media.models import Media
from app.core.quota import ByteBudget, DailyByteCounter, KeyedWindowCounter
from app.core.storage import StorageUnavailable
from app.core.writers import WriterRecord, find_writer
from tests.integration.admin_client import (
    SITE,
    add_writer,
    admin_client,
    open_writing_in,
    same_app_client,
    token,
)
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
# only so that what would wait for good fails: no measure of speed
_SOON = 20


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
    open_writing_in(app)
    for account in _GUESTS:
        await add_writer(db_session, account)
    clients = [same_app_client(app, sub=account) for account in _GUESTS]
    yield clients
    for client in clients:
        await client.aclose()


async def _put(
    client: httpx.AsyncClient, media_id: uuid.UUID | None = None, content: Any = _DATA
) -> httpx.Response:
    # longer than `_SOON`: a stuck upload must not let go while a test waits for somebody else
    async with asyncio.timeout(60):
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

    async with asyncio.timeout(_SOON):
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
        async with asyncio.timeout(_SOON):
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
    async with asyncio.timeout(_SOON):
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


async def test_写请求的频率上限__被拒的大图读得到429(
    app: FastAPI, guests: list[httpx.AsyncClient], port: int
) -> None:
    """As above, refused by the guard before anything is read and without taking a place."""
    rate = app.state.write_rate = KeyedWindowCounter(1, 60)
    assert rate.take(_GUESTS[0], app.state.clock()) == 0

    for _ in range(10):
        async with httpx.AsyncClient(
            base_url=f"http://127.0.0.1:{port}", trust_env=False, headers=guests[0].headers
        ) as browser:
            response = await _put(browser, content=bytes(5 * 1024**2))
            # the connection is still good: a read over it is answered
            read = await browser.get(_ADMIN_MEDIA)
        assert response.status_code == 429, response.text
        assert response.json()["code"] == "too_fast"
        assert int(response.headers["retry-after"]) > 0
        assert read.status_code == 200, read.text
    assert not _uploading(app, _GUESTS[0])


# fake account ids of fifteen invited writers: as many as the pool has connections
_CROWD = [f"9000000009{n:02}" for n in range(15)]
_FAILED = {"delete": "没删成，请稍后再试", "restore": "没恢复成，请稍后再试"}
_DONE = {"delete": 204, "restore": 200}


class _SlowBucket:
    """Copies and removals of the objects in `held` wait, in the thread that makes them, before
    they happen: as with a bucket that hangs, nobody can call them off."""

    def __init__(self, app: FastAPI, monkeypatch: pytest.MonkeyPatch) -> None:
        self.held: set[tuple[str, str]] = set()
        self.begun: list[tuple[str, str]] = []
        self.ended: list[tuple[str, str]] = []
        self.released = threading.Event()
        client = app.state.storage._s3()
        for name in ("copy", "delete"):
            method = f"{name}_object"
            monkeypatch.setattr(client, method, partial(self._call, name, getattr(client, method)))

    def _call(self, name: str, real: Callable[..., Any], **arguments: Any) -> Any:
        call = (name, arguments["Key"])
        held = call in self.held
        self.begun.append(call)
        if held:
            assert self.released.wait(60), "never released"
        answer = real(**arguments)
        self.ended.append(call)
        return answer


@pytest.fixture
def slow_bucket(
    app: FastAPI, author: httpx.AsyncClient, monkeypatch: pytest.MonkeyPatch
) -> Iterator[_SlowBucket]:
    slow = _SlowBucket(app, monkeypatch)
    yield slow
    slow.released.set()


@pytest.fixture
async def crowd(
    app: FastAPI, author: httpx.AsyncClient, db_session: AsyncSession
) -> AsyncIterator[list[httpx.AsyncClient]]:
    open_writing_in(app)
    for account in _CROWD:
        await add_writer(db_session, account)
    clients = [same_app_client(app, sub=account) for account in _CROWD]
    yield clients
    for client in clients:
        await client.aclose()


def _object(media_id: uuid.UUID, prefix: str = "media") -> str:
    return f"{prefix}/{media_id.hex}.png"


def _target(media_id: uuid.UUID, action: str) -> str:
    """What the action copies the image to."""
    return _object(media_id, "trash" if action == "delete" else "media")


def _leftover(media_id: uuid.UUID, action: str) -> str:
    """What the action removes once it is committed."""
    return _object(media_id, "media" if action == "delete" else "trash")


def _objects(bucket: Any) -> set[str]:
    return {item["Key"] for item in bucket.list_objects_v2(Bucket=BUCKET).get("Contents", [])}


async def _change(client: httpx.AsyncClient, media_id: uuid.UUID, action: str) -> httpx.Response:
    async with asyncio.timeout(60):
        return await client.post(f"{_ADMIN_MEDIA}/{media_id}/{action}")


async def _ready_for(client: httpx.AsyncClient, action: str) -> uuid.UUID:
    """A new image of the client's that the action can be done to."""
    media_id = uuid.uuid4()
    assert (await _put(client, media_id)).status_code == 201
    if action == "restore":
        assert (await _change(client, media_id, "delete")).status_code == 204
    return media_id


async def _is_deleted(session: AsyncSession, media_id: uuid.UUID) -> bool:
    statement = select(Media.deleted_at).where(Media.id == media_id)
    deleted_at = (await session.execute(statement)).scalar_one()
    await session.rollback()
    return deleted_at is not None


async def _assert_unchanged(
    session: AsyncSession, client: httpx.AsyncClient, media_id: uuid.UUID, action: str
) -> None:
    """As `_ready_for` left it, and the writer still sees it."""
    deleted = action == "restore"
    assert await _is_deleted(session, media_id) is deleted
    query = "?deleted=true" if deleted else ""
    response = await client.get(f"{_ADMIN_MEDIA}/{media_id}/content{query}")
    assert (response.status_code, response.content) == (200, _DATA)
    if deleted:
        assert (await client.get(f"{_ADMIN_MEDIA}/{media_id}/content")).status_code == 404


def _turns(app: FastAPI) -> int:
    """How many of the two turns are free."""
    free: int = app.state.image_work._value
    return free


def _changing(app: FastAPI, account: str) -> bool:
    if app.state.image_change_slots.enter(account):
        app.state.image_change_slots.leave(account)
        return False
    return True


def _assert_gave_up(response: httpx.Response, action: str, status: int = 503) -> None:
    """429 when no turn came, which is a limit and no fault; 503 when the work took too long."""
    assert response.status_code == status, response.text
    assert response.headers.get("retry-after") == ("5" if status == 429 else None)
    assert response.json()["code"] == "image_change_timeout"
    assert response.json()["message"] == _FAILED[action]
    assert response.headers["cache-control"] == "private, no-store"


async def _assert_all_free(app: FastAPI, account: str) -> None:
    """Also once the cleaning up is done."""
    await _until(lambda: not app.state.image_tasks)
    assert (_turns(app), _changing(app, account)) == (2, False)
    assert _connections(app) == 0


async def test_别人删图不挡住站长__存储卡住(
    app: FastAPI,
    author: httpx.AsyncClient,
    crowd: list[httpx.AsyncClient],
    reader: httpx.AsyncClient,
    slow_bucket: _SlowBucket,
    db_session: AsyncSession,
) -> None:
    actions = ["delete" if n % 2 else "restore" for n in range(15)]
    images = [
        await _ready_for(client, action) for client, action in zip(crowd, actions, strict=True)
    ]
    own = await _ready_for(author, "delete")
    slow_bucket.begun.clear()
    slow_bucket.held = {
        ("copy", _target(image, action)) for image, action in zip(images, actions, strict=True)
    }

    changes = [
        asyncio.create_task(_change(client, image, action))
        for client, image, action in zip(crowd, images, actions, strict=True)
    ]
    await _until(lambda: len(slow_bucket.begun) >= 2)
    # time enough for the others to ask for a connection, if they were going to
    await asyncio.sleep(0.5)
    async with asyncio.timeout(_SOON):
        uploaded, deleted, home = await asyncio.gather(
            _put(author), _change(author, own, "delete"), reader.get("/api/v1/posts")
        )

    assert (uploaded.status_code, deleted.status_code, home.status_code) == (201, 204, 200)
    assert len([call for call in slow_bucket.begun if call in slow_bucket.held]) == 2
    assert _connections(app) == 2
    slow_bucket.released.set()
    # who waited too long gave up, and then nothing happened
    for change, client, image, action in zip(changes, crowd, images, actions, strict=True):
        response = await change
        if response.status_code == _DONE[action]:
            assert await _is_deleted(db_session, image) is (action == "delete")
        else:
            _assert_gave_up(response, action, 429)
            await _assert_unchanged(db_session, client, image, action)


def test_别人删图不挡住站长__排队五秒生效十秒(app: FastAPI) -> None:
    assert changes.QUEUE_SECONDS == 5
    assert changes.COMMIT_SECONDS == 10


@pytest.mark.parametrize("action", ["delete", "restore"])
async def test_别人删图不挡住站长__等太久就放弃(
    app: FastAPI,
    guests: list[httpx.AsyncClient],
    db_session: AsyncSession,
    monkeypatch: pytest.MonkeyPatch,
    action: str,
) -> None:
    image = await _ready_for(guests[0], action)
    monkeypatch.setattr(changes, "QUEUE_SECONDS", 0.3)
    for _ in range(2):
        await app.state.image_work.acquire()

    response = await _change(guests[0], image, action)

    _assert_gave_up(response, action, 429)
    for _ in range(2):
        app.state.image_work.release()
    await asyncio.sleep(0.5)
    await _assert_unchanged(db_session, guests[0], image, action)
    await _assert_all_free(app, _GUESTS[0])
    monkeypatch.undo()
    assert (await _change(guests[0], image, action)).status_code == _DONE[action]


@pytest.mark.parametrize("action", ["delete", "restore"])
async def test_别人删图不挡住站长__复制太慢就放弃以后也不生效(
    app: FastAPI,
    guests: list[httpx.AsyncClient],
    bucket: Any,
    slow_bucket: _SlowBucket,
    db_session: AsyncSession,
    monkeypatch: pytest.MonkeyPatch,
    action: str,
) -> None:
    image = await _ready_for(guests[0], action)
    copying = ("copy", _target(image, action))
    slow_bucket.held = {copying}
    monkeypatch.setattr(changes, "COMMIT_SECONDS", 3)  # the copy must begin within it

    response = await _change(guests[0], image, action)

    _assert_gave_up(response, action)
    # the copy is still under way, so what it uses is still taken
    assert copying not in slow_bucket.ended
    assert (_turns(app), _connections(app), _changing(app, _GUESTS[0])) == (1, 1, True)
    slow_bucket.released.set()
    await _until(lambda: copying in slow_bucket.ended)
    await _assert_all_free(app, _GUESTS[0])
    await _assert_unchanged(db_session, guests[0], image, action)
    if action == "restore":
        # the original that the copy brought back is gone again
        assert _objects(bucket) == {_object(image, "trash")}


async def test_别人删图不挡住站长__时限从请求到达算起(
    app: FastAPI,
    guests: list[httpx.AsyncClient],
    db_session: AsyncSession,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    image = await _ready_for(guests[0], "delete")

    async def slow(*arguments: Any) -> WriterRecord:
        await asyncio.sleep(0.5)
        return await find_writer(*arguments)

    monkeypatch.setattr("app.core.admin.find_writer", slow)
    monkeypatch.setattr(changes, "COMMIT_SECONDS", 0.5)

    turns = app.state.image_work = _WatchedTurns(app)

    _assert_gave_up(await _change(guests[0], image, "delete"), "delete")

    await _assert_all_free(app, _GUESTS[0])
    # too late from the start, so no turn was taken
    assert turns.connections == []
    await _assert_unchanged(db_session, guests[0], image, "delete")


@pytest.mark.parametrize("action", ["delete", "restore"])
async def test_别人删图不挡住站长__已经在提交就等到结果(
    app: FastAPI,
    guests: list[httpx.AsyncClient],
    db_session: AsyncSession,
    monkeypatch: pytest.MonkeyPatch,
    action: str,
) -> None:
    image = await _ready_for(guests[0], action)
    real = AsyncSession.commit

    async def slow(session: AsyncSession) -> None:
        await asyncio.sleep(3.5)
        await real(session)

    with monkeypatch.context() as patched:
        patched.setattr(AsyncSession, "commit", slow)
        patched.setattr(changes, "COMMIT_SECONDS", 3)
        response = await _change(guests[0], image, action)

    assert response.status_code == _DONE[action], response.text
    assert await _is_deleted(db_session, image) is (action == "delete")


@pytest.mark.parametrize("action", ["delete", "restore"])
async def test_别人删图不挡住站长__提交途中请求被取消也清理(
    app: FastAPI,
    guests: list[httpx.AsyncClient],
    bucket: Any,
    db_session: AsyncSession,
    monkeypatch: pytest.MonkeyPatch,
    action: str,
) -> None:
    image = await _ready_for(guests[0], action)
    real = AsyncSession.commit
    committing, released = asyncio.Event(), asyncio.Event()

    async def held(session: AsyncSession) -> None:
        committing.set()
        await released.wait()
        await real(session)

    with monkeypatch.context() as patched:
        patched.setattr(AsyncSession, "commit", held)
        change = asyncio.create_task(_change(guests[0], image, action))
        await asyncio.wait_for(committing.wait(), 10)
        change.cancel()
        await asyncio.wait([change])
        released.set()
        await _assert_all_free(app, _GUESTS[0])

    assert await _is_deleted(db_session, image) is (action == "delete")
    assert _objects(bucket) == {_target(image, action)}


@pytest.mark.parametrize("stage", ["排队", "复制"])
async def test_别人删图不挡住站长__同一个人连着发(
    app: FastAPI,
    guests: list[httpx.AsyncClient],
    slow_bucket: _SlowBucket,
    db_session: AsyncSession,
    monkeypatch: pytest.MonkeyPatch,
    stage: str,
) -> None:
    # the first must not give up while the others are refused
    monkeypatch.setattr(changes, "QUEUE_SECONDS", 60)
    monkeypatch.setattr(changes, "COMMIT_SECONDS", 60)
    images = {action: await _ready_for(guests[0], action) for action in ("delete", "restore")}
    first = await _ready_for(guests[0], "delete")
    if stage == "排队":
        for _ in range(2):
            await app.state.image_work.acquire()
    slow_bucket.held = {("copy", _target(first, "delete"))}
    pending = asyncio.create_task(_change(guests[0], first, "delete"))
    await _until(lambda: _changing(app, _GUESTS[0]))

    for _ in range(5):
        for action, image in images.items():
            async with asyncio.timeout(_SOON):
                response = await _change(guests[0], image, action)
            assert response.status_code == 429, response.text
            assert response.json()["code"] == "image_busy"
            assert response.json()["message"] == _FAILED[action]
            assert response.headers["retry-after"] == "5"

    for action, image in images.items():
        await _assert_unchanged(db_session, guests[0], image, action)
    if stage == "排队":
        for _ in range(2):
            app.state.image_work.release()
    slow_bucket.released.set()
    assert (await pending).status_code == 204
    assert (await _change(guests[0], images["delete"], "delete")).status_code == 204


@pytest.mark.parametrize("action", ["delete", "restore"])
@pytest.mark.parametrize(
    ("error", "status"), [(StorageUnavailable(), 503), (RuntimeError("broken"), 500)]
)
async def test_别人删图不挡住站长__出错后归还名额(
    app: FastAPI,
    guests: list[httpx.AsyncClient],
    db_session: AsyncSession,
    monkeypatch: pytest.MonkeyPatch,
    action: str,
    error: Exception,
    status: int,
) -> None:
    image = await _ready_for(guests[0], action)

    async def copy(*_: object) -> bool:
        raise error

    with monkeypatch.context() as broken:
        broken.setattr(app.state.storage, "copy", copy)
        assert (await _change(guests[0], image, action)).status_code == status

    await _assert_all_free(app, _GUESTS[0])
    await _assert_unchanged(db_session, guests[0], image, action)
    assert (await _change(guests[0], image, action)).status_code == _DONE[action]


async def test_别人删图不挡住站长__恢复没提交成也清掉多出来的原件(
    app: FastAPI,
    guests: list[httpx.AsyncClient],
    bucket: Any,
    slow_bucket: _SlowBucket,
    db_session: AsyncSession,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """After an exception FastAPI runs no background task of the request."""
    image = await _ready_for(guests[0], "restore")

    async def commit(_: AsyncSession) -> None:
        raise RuntimeError("broken")

    with monkeypatch.context() as broken:
        broken.setattr(AsyncSession, "commit", commit)
        assert (await _change(guests[0], image, "restore")).status_code == 500
        assert ("copy", _object(image)) in slow_bucket.ended
        await _assert_all_free(app, _GUESTS[0])

    assert _objects(bucket) == {_object(image, "trash")}
    await _assert_unchanged(db_session, guests[0], image, "restore")


@pytest.mark.parametrize("action", ["delete", "restore"])
@pytest.mark.parametrize("stage", ["排队", "复制"])
async def test_别人删图不挡住站长__任务被取消后不再生效并归还名额(
    app: FastAPI,
    guests: list[httpx.AsyncClient],
    bucket: Any,
    slow_bucket: _SlowBucket,
    db_session: AsyncSession,
    stage: str,
    action: str,
) -> None:
    image = await _ready_for(guests[0], action)
    copying = ("copy", _target(image, action))
    slow_bucket.held = {copying}
    slow_bucket.begun.clear()
    if stage == "排队":
        for _ in range(2):
            await app.state.image_work.acquire()
    change = asyncio.create_task(_change(guests[0], image, action))
    await _until(lambda: _changing(app, _GUESTS[0]) if stage == "排队" else bool(slow_bucket.begun))
    await asyncio.sleep(0.1)

    change.cancel()
    await asyncio.wait([change])

    assert change.cancelled()
    if stage == "排队":
        assert not _changing(app, _GUESTS[0])
        for _ in range(2):
            app.state.image_work.release()
    else:
        # the copy itself was not cancelled: its turn and its connection are still in use
        await asyncio.sleep(0.2)
        assert (_turns(app), _connections(app), _changing(app, _GUESTS[0])) == (1, 1, True)
        slow_bucket.released.set()
        await _until(lambda: copying in slow_bucket.ended)
    await _assert_all_free(app, _GUESTS[0])
    await _assert_unchanged(db_session, guests[0], image, action)
    if action == "restore":
        assert _objects(bucket) == {_object(image, "trash")}


@pytest.mark.parametrize("action", ["delete", "restore"])
async def test_别人删图不挡住站长__清理卡住时回答已经发出(
    app: FastAPI,
    guests: list[httpx.AsyncClient],
    bucket: Any,
    slow_bucket: _SlowBucket,
    db_session: AsyncSession,
    port: int,
    action: str,
) -> None:
    image = await _ready_for(guests[0], action)
    cleaning = ("delete", _leftover(image, action))
    slow_bucket.held = {cleaning}

    async with httpx.AsyncClient(
        base_url=f"http://127.0.0.1:{port}", trust_env=False, headers=guests[0].headers
    ) as browser:
        response = await _change(browser, image, action)

    assert response.status_code == _DONE[action], response.text
    assert await _is_deleted(db_session, image) is (action == "delete")
    await _until(lambda: cleaning in slow_bucket.begun)
    assert cleaning not in slow_bucket.ended
    # cleaning takes one of the two turns, and the writer may already go on
    assert (_turns(app), _changing(app, _GUESTS[0])) == (1, False)
    slow_bucket.released.set()
    await _assert_all_free(app, _GUESTS[0])
    assert _objects(bucket) == {_target(image, action)}


async def test_别人删图不挡住站长__清理途中被取消也占到存储返回(
    app: FastAPI,
    guests: list[httpx.AsyncClient],
    slow_bucket: _SlowBucket,
) -> None:
    image = await _ready_for(guests[0], "delete")
    cleaning = ("delete", _object(image))
    slow_bucket.held = {cleaning}
    change = asyncio.create_task(_change(guests[0], image, "delete"))
    await _until(lambda: cleaning in slow_bucket.begun)

    change.cancel()
    await asyncio.wait([change])
    await asyncio.sleep(0.2)

    # the row stays locked as well, so a restore cannot come before the removal
    assert (_turns(app), _connections(app)) == (1, 1)
    slow_bucket.released.set()
    await _assert_all_free(app, _GUESTS[0])


async def test_别人删图不挡住站长__停机前等清理做完(
    app: FastAPI,
    postgres_url: str,
    bucket: Any,
    db_session: AsyncSession,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    await add_writer(db_session, _GUESTS[0])
    open_writing_in(app)
    slow = _SlowBucket(app, monkeypatch)
    async with (
        admin_client(postgres_url, app=app),
        same_app_client(app, sub=_GUESTS[0]) as guest,
    ):
        image = await _ready_for(guest, "restore")
        slow.held = {("copy", _object(image))}
        monkeypatch.setattr(changes, "COMMIT_SECONDS", 3)  # the copy must begin within it
        _assert_gave_up(await _change(guest, image, "restore"), "restore")
        asyncio.get_running_loop().call_later(0.3, slow.released.set)

    assert slow.ended[-2:] == [("copy", _object(image)), ("delete", _object(image))]
    assert _objects(bucket) == {_object(image, "trash")}


async def test_别人删图不挡住站长__停机等够二十秒就取消并等它们留下的事做完(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    assert changes._SETTLE_SECONDS == 20  # the container is killed 30 s after it is told to stop
    monkeypatch.setattr(changes, "_SETTLE_SECONDS", 0.1)
    state = State({"image_tasks": set()})
    ended: list[str] = []

    async def undo() -> None:
        await asyncio.sleep(0.1)
        ended.append("undo")

    async def stuck() -> None:
        try:
            await asyncio.Event().wait()
        finally:
            ended.append("stuck")
            changes._keep(state, undo())

    changes._keep(state, stuck())

    await changes.settle(state)

    assert ended == ["stuck", "undo"]
    assert not state.image_tasks


class _GatedTurns(asyncio.Semaphore):
    """The second to ask for a turn is kept waiting until `gate` is set."""

    def __init__(self) -> None:
        super().__init__(2)
        self.asked = 0
        self.gate = asyncio.Event()

    async def acquire(self) -> Literal[True]:
        self.asked += 1
        if self.asked == 2:
            await self.gate.wait()
        return await super().acquire()


@pytest.mark.parametrize("action", ["delete", "restore"])
async def test_别人删图不挡住站长__清理之前被反向操作则不清理(
    app: FastAPI,
    guests: list[httpx.AsyncClient],
    bucket: Any,
    action: str,
) -> None:
    opposite = "restore" if action == "delete" else "delete"
    image = await _ready_for(guests[0], action)
    turns = app.state.image_work = _GatedTurns()
    change = asyncio.create_task(_change(guests[0], image, action))
    await _until(lambda: turns.asked == 2)

    assert (await _change(guests[0], image, opposite)).status_code == _DONE[opposite]
    turns.gate.set()

    assert (await change).status_code == _DONE[action]
    assert _objects(bucket) == {_target(image, opposite)}


async def test_别人删图不挡住站长__清理出错只记类型(
    app: FastAPI,
    guests: list[httpx.AsyncClient],
    monkeypatch: pytest.MonkeyPatch,
    caplog: pytest.LogCaptureFixture,
) -> None:
    image = await _ready_for(guests[0], "delete")

    async def delete(_: str) -> None:
        raise RuntimeError("secret")

    monkeypatch.setattr(app.state.storage, "delete", delete)

    assert (await _change(guests[0], image, "delete")).status_code == 204

    await _assert_all_free(app, _GUESTS[0])
    assert "image cleanup failed: RuntimeError" in caplog.messages
    assert "secret" not in caplog.text
    assert _GUESTS[0] not in caplog.text


async def test_别人删图不挡住站长__站长删除恢复不排队也不限个数(
    app: FastAPI, author: httpx.AsyncClient, bucket: Any, monkeypatch: pytest.MonkeyPatch
) -> None:
    images = {action: await _ready_for(author, action) for action in ("delete", "restore")}
    for _ in range(2):
        await app.state.image_work.acquire()
    monkeypatch.setattr(changes, "COMMIT_SECONDS", 0)

    responses = await asyncio.gather(
        *(_change(author, image, action) for action, image in images.items())
    )

    assert [response.status_code for response in responses] == [204, 200]
    assert _objects(bucket) == {_target(image, action) for action, image in images.items()}

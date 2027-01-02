"""Bodies of writes: received whole, in time and within a limit before the write takes a place or
asks the database (update-guest-limits design D18).

Real PostgreSQL; the bucket is moto's, behind an endpoint that does not resolve.
"""

from __future__ import annotations

import asyncio
import json
import socket
import time
import uuid
from collections.abc import AsyncIterator, Callable, Coroutine
from datetime import UTC, datetime
from typing import Any

import httpx
import pytest
from fastapi import FastAPI
from sqlalchemy.ext.asyncio import AsyncSession

from app.core import bodies
from app.core.quota.slots import Places
from tests.integration.admin_client import AUTHOR, SITE, STRANGER, same_app_client, token
from tests.integration.author_content import rows_of, stored_rows
from tests.integration.posts_factory import make_post
from tests.integration.test_account_events import _URL, _bearer, _event
from tests.integration.test_media_in_flight import _GUESTS, _connections, _put, _until, guests, port
from tests.integration.test_media_serving import app, author, bucket

__all__ = ["app", "author", "bucket", "guests", "port"]  # fixtures

# only so that what would wait for good fails: no measure of speed
_SOON = 20
_POSTS = "/api/v1/admin/posts"
_LEAVE = "/api/v1/admin/my-data/leave"
_REACTIONS = "/api/v1/me/reactions"
_LIKED = {"slug": "live", "kind": "like", "on": True}
_JSON = {"Content-Type": "application/json"}

Start = Callable[[Coroutine[Any, Any, httpx.Response]], asyncio.Task[httpx.Response]]


class _Body:
    """A body sent in parts, whose length is not announced; `asked` is how many were taken."""

    def __init__(self, *parts: bytes, pause: float = 0, stall: bool = False) -> None:
        self.parts = parts
        self.pause = pause
        self.stall = stall
        self.more = asyncio.Event()
        self.asked = 0

    async def __aiter__(self) -> AsyncIterator[bytes]:
        for n, part in enumerate(self.parts):
            self.asked += 1
            if n:
                await asyncio.sleep(self.pause)
            if n == 1 and self.stall:
                await self.more.wait()
            yield part


def _new(title: str = "标题") -> bytes:
    return json.dumps({"id": str(uuid.uuid4()), "title": title}).encode()


def _stalled(data: bytes | None = None) -> _Body:
    """Only the beginning, until `more` is set."""
    data = data or _new()
    return _Body(data[:5], data[5:], stall=True)


async def _create(client: httpx.AsyncClient, content: Any = None) -> httpx.Response:
    return await client.post(_POSTS, content=content or _new(), headers=_JSON)


@pytest.fixture
async def start() -> AsyncIterator[Start]:
    """Requests left under way, given up at the end."""
    tasks: list[asyncio.Task[httpx.Response]] = []

    def begin(request: Coroutine[Any, Any, httpx.Response]) -> asyncio.Task[httpx.Response]:
        tasks.append(asyncio.create_task(request))
        return tasks[-1]

    yield begin
    for task in tasks:
        task.cancel()
    await asyncio.gather(*tasks, return_exceptions=True)


def _receiving(app: FastAPI) -> int:
    places = app.state.body_places
    taken: int = places.total - places._free._value
    return taken


async def _none_held(app: FastAPI) -> None:
    await _until(lambda: _connections(app) == 0 and not app.state.image_tasks)
    for places in (app.state.write_places, app.state.body_places):
        assert (dict(places._taken), places._free._value) == ({}, places.total)


def _assert_too_fast(response: httpx.Response) -> None:
    assert response.status_code == 429, response.text
    assert response.json()["code"] == "too_fast"
    assert response.headers["retry-after"] == "5"


async def test_请求体先收完再处理__四个人各用九秒传完时第五个人正常保存(
    app: FastAPI, guests: list[httpx.AsyncClient], start: Start
) -> None:
    def slow() -> _Body:
        data = _new()
        return _Body(*(data[n : n + 8] for n in range(0, 72, 8)), data[72:], pause=1)

    began = time.monotonic()
    sending = [start(_create(client, slow())) for client in guests[:4]]
    await asyncio.sleep(0.5)

    async with asyncio.timeout(_SOON):
        saved = await _create(guests[4])

    assert saved.status_code == 201, saved.text
    assert not any(task.done() for task in sending)
    assert [(await task).status_code for task in sending] == [201] * 4
    assert time.monotonic() - began >= 9
    await _none_held(app)


async def test_请求体先收完再处理__没收完的到时间回408别人照常(
    app: FastAPI, guests: list[httpx.AsyncClient], db_session: AsyncSession, start: Start
) -> None:
    app.state.settings.reactions_enabled = True
    await make_post(db_session, "live", published_at=datetime(2029, 1, 1, tzinfo=UTC))
    began = time.monotonic()
    stuck = [start(_create(client, _stalled())) for client in guests[:4]]
    await asyncio.sleep(0.5)

    async with asyncio.timeout(_SOON):
        saved = await _create(guests[4])
        liked = await guests[5].post(_REACTIONS, json=_LIKED)

    assert (saved.status_code, liked.status_code) == (201, 200)
    assert not any(task.done() for task in stuck), "they were waited for"
    async with asyncio.timeout(60):
        answers = [await task for task in stuck]
    assert time.monotonic() - began >= 14.5
    for answer in answers:
        assert answer.status_code == 408, answer.text
        assert answer.json()["code"] == "request_timeout"
        assert answer.headers["cache-control"] == "private, no-store"
    rows = await stored_rows(db_session)
    assert len(rows["post_working_copies"]) == 1, "a body that never came whole was stored"
    await _none_held(app)


@pytest.mark.parametrize(
    ("sub", "mfa", "origin", "status", "code"),
    [
        (None, True, SITE, 401, "unauthenticated"),
        (AUTHOR, False, SITE, 403, "mfa_required"),
        (_GUESTS[0], True, "https://curryxu.com", 403, "origin_not_allowed"),
    ],
    ids=["未登录", "站长未过两步验证", "错误来源"],
)
async def test_请求体先收完再处理__不查数据库就能拒绝的不读请求体(
    app: FastAPI,
    guests: list[httpx.AsyncClient],
    sub: str | None,
    mfa: bool,
    origin: str,
    status: int,
    code: str,
) -> None:
    body = _stalled()
    headers = {"Origin": origin}
    if sub is not None:
        headers["Cookie"] = f"cx_access={token(sub=sub, mfa=mfa)}"
    async with same_app_client(app, sub=None) as client, asyncio.timeout(_SOON):
        answer = await client.post(_POSTS, content=body, headers=_JSON | headers)

    assert (answer.status_code, answer.json()["code"]) == (status, code)
    assert body.asked == 0


@pytest.mark.parametrize(
    "content", [b"{", b"\xff\xfe\x00", b"[]"], ids=["坏JSON", "非UTF8", "数组"]
)
async def test_请求体先收完再处理__不是作者的先说没有权限(
    app: FastAPI, guests: list[httpx.AsyncClient], content: bytes
) -> None:
    app.state.settings.open_writing_enabled = False
    async with same_app_client(app, sub=STRANGER) as stranger:
        refused = await _create(stranger, content)
    app.state.settings.open_writing_enabled = True  # for who may write
    invalid = await _create(guests[0], content)

    assert (refused.status_code, refused.json()["code"]) == (403, "not_author")
    assert refused.json()["message"] == "该账号不能写作"
    assert (invalid.status_code, invalid.json()["code"]) == (400, "validation_failed")
    await _none_held(app)


@pytest.mark.parametrize("who", ["作者", "站长"])
async def test_请求体先收完再处理__没写长度的超过上限就停(
    app: FastAPI, author: httpx.AsyncClient, guests: list[httpx.AsyncClient], who: str
) -> None:
    client = guests[0] if who == "作者" else author
    body = _Body(*[b" " * (256 * 1024)] * 40)

    answer = await _create(client, body)

    assert answer.status_code == 413, answer.text
    assert answer.json()["detail"] == "提交的内容过大"
    assert body.asked == 5, "it was read on past the limit"
    await _none_held(app)


async def test_请求体先收完再处理__每个账号同时最多接收三个(
    app: FastAPI,
    author: httpx.AsyncClient,
    guests: list[httpx.AsyncClient],
    db_session: AsyncSession,
    start: Start,
) -> None:
    app.state.settings.reactions_enabled = True
    await make_post(db_session, "live", published_at=datetime(2029, 1, 1, tzinfo=UTC))
    waiting = [_stalled() for _ in range(3)]
    sending = [start(_create(guests[0], body)) for body in waiting]
    await _until(lambda: _receiving(app) == 3)
    refused = _stalled()

    async with asyncio.timeout(_SOON):
        _assert_too_fast(await _create(guests[0], refused))
        assert refused.asked == 0
        # neither another account's nor what is not received here
        assert (await _create(guests[1])).status_code == 201
        assert (await _put(guests[0])).status_code == 201
        assert (await guests[0].delete("/api/v1/me/data")).status_code == 204
        # a like is received here too, in the same places
        _assert_too_fast(await guests[0].post(_REACTIONS, json=_LIKED))
        assert (await guests[1].post(_REACTIONS, json=_LIKED)).status_code == 200

    owners = [_stalled() for _ in range(5)]
    owner = [start(_create(author, body)) for body in owners]
    await _until(lambda: all(body.asked == 2 for body in owners))
    for body in (*waiting, *owners):
        body.more.set()
    assert [(await task).status_code for task in (*sending, *owner)] == [201] * 8
    await _none_held(app)


async def test_请求体先收完再处理__合计满了后来的先等着不读(
    app: FastAPI, author: httpx.AsyncClient, guests: list[httpx.AsyncClient], start: Start
) -> None:
    app.state.body_places = Places(3, 4, wait_seconds=0.5)
    waiting = [_stalled() for _ in range(4)]
    sending = [
        start(_create(client, body))
        for client, body in zip([*guests[:2], *guests[:2]], waiting, strict=True)
    ]
    await _until(lambda: _receiving(app) == 4)

    refused = _stalled()
    _assert_too_fast(await _create(guests[2], refused))
    assert refused.asked == 0
    async with asyncio.timeout(_SOON):
        assert (await _create(author)).status_code == 201
        # what sends no body needs no room for one
        assert (await _put(guests[2])).status_code == 201

    app.state.body_places.wait_seconds = 60
    later = _Body(_new())
    queued = start(_create(guests[2], later))
    await asyncio.sleep(0.3)
    assert later.asked == 0
    waiting[0].more.set()
    async with asyncio.timeout(_SOON):
        assert (await queued).status_code == 201
    for body in waiting:
        body.more.set()
    assert [(await task).status_code for task in sending] == [201] * 4
    await _none_held(app)


async def test_请求体先收完再处理__收完了在等名额的仍算在合计里(
    app: FastAPI, guests: list[httpx.AsyncClient], start: Start
) -> None:
    places = app.state.write_places
    for account in ("x", "x", "y", "y"):
        assert await places.enter(account)

    queued = start(_create(guests[0]))
    await _until(lambda: _receiving(app) == 1)
    await asyncio.sleep(0.3)

    assert _receiving(app) == 1
    for account in ("x", "x", "y", "y"):
        places.leave(account)
    assert (await queued).status_code == 201
    await _none_held(app)


@pytest.mark.parametrize("way", ["退出写作", "注销通知"])
async def test_请求体先收完再处理__退出和注销不受影响(
    app: FastAPI,
    guests: list[httpx.AsyncClient],
    db_session: AsyncSession,
    start: Start,
    way: str,
) -> None:
    waiting = [_stalled() for _ in range(3)]
    sending = [start(_create(guests[0], body)) for body in waiting]
    await _until(lambda: all(body.asked == 2 for body in waiting))

    async with asyncio.timeout(_SOON), same_app_client(app, sub=None) as login_service:
        if way == "退出写作":
            ended = await guests[0].post(_LEAVE, json={"keepPublished": False, "confirm": True})
        else:
            ended = await login_service.post(_URL, headers=_bearer(_event(sub=_GUESTS[0])))

    assert ended.status_code == 204, ended.text
    for body in waiting:
        body.more.set()
    expected = (403, "not_started") if way == "退出写作" else (401, "unauthenticated")
    for task in sending:
        answer = await task
        assert (answer.status_code, answer.json()["code"]) == expected
    assert not any(rows_of(await stored_rows(db_session), _GUESTS[0]).values())
    await _none_held(app)


@pytest.mark.parametrize("end", ["到时间", "对方断开"])
async def test_请求体先收完再处理__真的连接上没传完时归还(
    app: FastAPI,
    guests: list[httpx.AsyncClient],
    port: int,
    monkeypatch: pytest.MonkeyPatch,
    end: str,
) -> None:
    monkeypatch.setattr(bodies, "RECEIVE_SECONDS", 0.5 if end == "到时间" else 60)
    head = [
        f"POST {_POSTS} HTTP/1.1",
        "Host: test",
        f"Cookie: cx_access={token(sub=_GUESTS[0])}",
        f"Origin: {SITE}",
        "Content-Type: application/json",
        "Content-Length: 1000",
    ]
    client = socket.create_connection(("127.0.0.1", port))
    client.setblocking(False)
    loop = asyncio.get_running_loop()
    await loop.sock_sendall(client, "\r\n".join([*head, "", '{"id"']).encode())

    if end == "到时间":
        async with asyncio.timeout(_SOON):
            answer = await loop.sock_recv(client, 4096)
        assert answer.startswith(b"HTTP/1.1 408")
    else:
        await _until(lambda: _receiving(app) == 1)
    client.close()

    await _until(lambda: _receiving(app) == 0)
    await _none_held(app)


async def test_请求体先收完再处理__任务被取消也归还(
    app: FastAPI, guests: list[httpx.AsyncClient], start: Start
) -> None:
    sending = start(_create(guests[0], _stalled()))
    await _until(lambda: _receiving(app) == 1)

    sending.cancel()
    await asyncio.wait([sending])

    assert sending.cancelled()
    await _none_held(app)


def test_请求体先收完再处理__应用里的数字(app: FastAPI) -> None:
    held = app.state.body_places

    assert bodies.RECEIVE_SECONDS == 15
    assert (held.per_key, held.total, held.wait_seconds) == (3, 16, 5)


async def test_请求体先收完再处理__等位置的时间算进时限(
    app: FastAPI,
    guests: list[httpx.AsyncClient],
    start: Start,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Told by the answer, not by a clock: once the place is free the body arrives at once, so
    with any time of its own left the request would succeed."""

    def quick() -> _Body:
        data = _new()
        return _Body(data[:5], data[5:], pause=0.01)

    monkeypatch.setattr(bodies, "RECEIVE_SECONDS", 1)
    places = app.state.body_places = Places(3, 1, wait_seconds=60)
    assert await places.enter("x")
    body = quick()
    waiting = start(_create(guests[0], body))
    await _until(lambda: places._taken[_GUESTS[0]] == 1)
    await asyncio.sleep(1.1)
    assert not waiting.done()
    assert body.asked == 0

    places.leave("x")

    assert (await waiting).status_code == 408
    # the same body, when there was nothing to wait for
    monkeypatch.setattr(bodies, "RECEIVE_SECONDS", 60)
    assert (await _create(guests[0], quick())).status_code == 201
    await _none_held(app)

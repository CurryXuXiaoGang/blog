"""Writes at the same time: how many one account, and everyone but the site owner together, may
have under way (update-guest-limits design D16). One account leaves once at a time.

Real PostgreSQL; the bucket is moto's, behind an endpoint that does not resolve.
"""

from __future__ import annotations

import asyncio
import uuid
from collections.abc import AsyncIterator, Callable, Coroutine
from datetime import UTC, datetime
from typing import Any

import httpx
import pytest
from fastapi import FastAPI
from sqlalchemy import select, text
from sqlalchemy.ext.asyncio import AsyncSession

from app.content.admin_service import AdminService
from app.content.author_data import service
from app.content.interactions import data_service
from app.content.models import Post
from app.core.writers import AuthorAccount
from tests.integration.admin_client import same_app_client
from tests.integration.author_content import rows_of, stored_rows
from tests.integration.posts_factory import make_post
from tests.integration.test_account_events import _URL, _bearer, _event
from tests.integration.test_media_in_flight import (
    _GUESTS,
    _change,
    _connections,
    _object,
    _put,
    _ready_for,
    _SlowBucket,
    _start_stuck,
    _StuckStorage,
    _until,
    guests,
    slow_bucket,
    storage,
)
from tests.integration.test_media_serving import app, author, bucket, reader

__all__ = ["app", "author", "bucket", "guests", "reader", "slow_bucket", "storage"]  # fixtures

# only so that what would wait for good fails: no measure of speed
_SOON = 20
_MANY = 14
# two images, the two endings that wait for them, and the writes together
_MOST = 8
_ADMIN = "/api/v1/admin"
_LEAVE = f"{_ADMIN}/my-data/leave"
_NO_STORE = "private, no-store"

Send = Callable[[httpx.AsyncClient, int], Coroutine[Any, Any, httpx.Response]]


class _UnderWay:
    """Requests left waiting. Let go and awaited at the end, also when the test fails."""

    def __init__(self, app: FastAPI, storage: _StuckStorage, slow: _SlowBucket) -> None:
        self.app = app
        self.storage = storage
        self.slow = slow
        self.tasks: list[asyncio.Task[httpx.Response]] = []
        self.login_service = same_app_client(app, sub=None)

    def start(self, request: Coroutine[Any, Any, httpx.Response]) -> asyncio.Task[httpx.Response]:
        task = asyncio.create_task(request)
        self.tasks.append(task)
        return task

    async def storing(self, client: httpx.AsyncClient) -> asyncio.Task[httpx.Response]:
        task = _start_stuck(client, self.storage)
        self.tasks.append(task)
        await _until(lambda: bool(self.storage.writing))
        return task

    async def cleaning_up(self, client: httpx.AsyncClient, image: uuid.UUID) -> None:
        """A delete that is done but for its old file, which storage does not let go of."""
        call = ("delete", _object(image))
        self.slow.held.add(call)
        self.start(_change(client, image, "delete"))
        await _until(lambda: call in self.slow.begun)

    def notice(self, account: str) -> asyncio.Task[httpx.Response]:
        return self.start(self.login_service.post(_URL, headers=_bearer(_event(sub=account))))

    async def release(self) -> None:
        self.storage.released.set()
        self.slow.released.set()
        async with asyncio.timeout(30):
            await asyncio.gather(*self.tasks, return_exceptions=True)


@pytest.fixture
async def under_way(
    app: FastAPI,
    guests: list[httpx.AsyncClient],
    storage: _StuckStorage,
    slow_bucket: _SlowBucket,
    monkeypatch: pytest.MonkeyPatch,
) -> AsyncIterator[_UnderWay]:
    async def later(*_: object) -> None:
        return

    # leaving moves files after its answer, and this client would wait for that too
    monkeypatch.setattr(service, "sweep_once", later)
    held = _UnderWay(app, storage, slow_bucket)
    yield held
    await held.release()
    await held.login_service.aclose()


async def _waiting_for_a_lock(session: AsyncSession, count: int) -> None:
    query = text("SELECT count(*) FROM pg_locks WHERE NOT granted")
    for _ in range(1000):  # about ten seconds
        found = (await session.execute(query)).scalar_one()
        await session.rollback()
        if found == count:
            return
        await asyncio.sleep(0.01)
    pytest.fail(f"never {count} waiting for a lock")


async def _leave(client: httpx.AsyncClient, _: int = 0) -> httpx.Response:
    return await client.post(_LEAVE, json={"keepPublished": False, "confirm": True})


async def _create(client: httpx.AsyncClient, n: int) -> httpx.Response:
    return await client.post(f"{_ADMIN}/posts", json={"id": str(uuid.uuid4()), "title": f"第{n}篇"})


async def _erase(client: httpx.AsyncClient, _: int) -> httpx.Response:
    return await client.delete("/api/v1/me/data")


async def _react(client: httpx.AsyncClient, kind: str) -> httpx.Response:
    wanted = {"slug": "live", "kind": kind, "on": True}
    return await client.post("/api/v1/me/reactions", json=wanted)


async def _like(client: httpx.AsyncClient, _: int) -> httpx.Response:
    return await _react(client, "like")


async def _assert_open(author: httpx.AsyncClient, reader: httpx.AsyncClient) -> None:
    """The home page's list and the site owner's own, both soon."""
    async with asyncio.timeout(_SOON):
        answers = await asyncio.gather(reader.get("/api/v1/posts"), author.get(f"{_ADMIN}/posts"))
    assert [answer.status_code for answer in answers] == [200, 200]


def _assert_refused(response: httpx.Response, code: str) -> None:
    assert response.status_code == 429, response.text
    assert response.json()["code"] == code
    assert response.headers["retry-after"] == "5"
    assert response.json()["retryAfterSeconds"] == 5
    assert response.headers["cache-control"] == _NO_STORE


async def _assert_none_held(app: FastAPI) -> None:
    await _until(lambda: not app.state.image_tasks and _connections(app) == 0)
    places = app.state.write_places
    assert (dict(places._taken), places._free._value) == ({}, places.total)
    assert app.state.leave_slots._taken == set()


async def test_同时进行的写请求上限__每个账号同时只处理一个退出请求(
    app: FastAPI,
    author: httpx.AsyncClient,
    reader: httpx.AsyncClient,
    guests: list[httpx.AsyncClient],
    db_session: AsyncSession,
    under_way: _UnderWay,
) -> None:
    upload = await under_way.storing(guests[0])
    leaving = [under_way.start(_leave(guests[0])) for _ in range(_MANY)]
    await asyncio.sleep(0.3)

    await _assert_open(author, reader)

    await _until(lambda: sum(task.done() for task in leaving) == _MANY - 1)
    refused = [task.result() for task in leaving if task.done()]
    assert len(refused) == _MANY - 1
    for response in refused:
        _assert_refused(response, "leave_busy")
        assert response.json()["message"] == "上一次退出还在处理，请稍后再试"
    await under_way.release()
    assert upload.result().status_code == 201
    assert sorted(task.result().status_code for task in leaving) == [204] + [429] * (_MANY - 1)
    assert not any(rows_of(await stored_rows(db_session), _GUESTS[0]).values())
    assert (await _leave(guests[0])).json()["code"] == "not_started"
    await _assert_none_held(app)


@pytest.mark.parametrize("accounts", [1, 3])
@pytest.mark.parametrize("ending", ["退出写作", "注销通知"])
async def test_同时进行的写请求上限__有退出或注销在等时连着写(
    app: FastAPI,
    author: httpx.AsyncClient,
    reader: httpx.AsyncClient,
    guests: list[httpx.AsyncClient],
    db_session: AsyncSession,
    under_way: _UnderWay,
    ending: str,
    accounts: int,
) -> None:
    images = [await _ready_for(client, "delete") for client in guests[:2]]
    for client, image in zip(guests, images[:accounts], strict=False):
        await under_way.cleaning_up(client, image)
    ends = [
        under_way.start(_leave(guests[n])) if ending == "退出写作" else under_way.notice(_GUESTS[n])
        for n in range(accounts)
    ]
    await asyncio.sleep(0.3)
    writes = [
        under_way.start(_create(client, n)) for n in range(_MANY) for client in guests[:accounts]
    ]
    await asyncio.sleep(0.3)

    await _assert_open(author, reader)

    assert _connections(app) <= _MOST
    for task in writes:
        if task.done() and task.result().status_code == 429:
            _assert_refused(task.result(), "too_fast")
    await under_way.release()
    assert {task.result().status_code for task in ends} == {204}
    rows = await stored_rows(db_session)
    for account in _GUESTS[:accounts]:
        assert not any(rows_of(rows, account).values())
    await _assert_none_held(app)


@pytest.mark.parametrize("accounts", [1, 3])
@pytest.mark.parametrize("send", [_erase, _like], ids=["删除读者数据", "点赞"])
async def test_同时进行的写请求上限__有注销在等时读者连着写(
    app: FastAPI,
    author: httpx.AsyncClient,
    reader: httpx.AsyncClient,
    guests: list[httpx.AsyncClient],
    db_session: AsyncSession,
    under_way: _UnderWay,
    send: Send,
    accounts: int,
) -> None:
    app.state.settings.reactions_enabled = True
    await make_post(db_session, "live", published_at=datetime(2029, 1, 1, tzinfo=UTC))
    images = [await _ready_for(client, "delete") for client in guests[:2]]
    for client, image in zip(guests, images[:accounts], strict=False):
        await under_way.cleaning_up(client, image)
    ends = [under_way.notice(account) for account in _GUESTS[:accounts]]
    await asyncio.sleep(0.3)
    writes = [
        under_way.start(send(client, n)) for n in range(_MANY) for client in guests[:accounts]
    ]
    await asyncio.sleep(0.3)

    await _assert_open(author, reader)

    assert _connections(app) <= _MOST
    await under_way.release()
    assert {task.result().status_code for task in ends} == {204}
    # let in before the notice, or refused: nobody writes after the account is gone
    assert {task.result().status_code for task in writes} <= {200, 204, 401, 429}
    await _assert_none_held(app)


async def test_同时进行的写请求上限__正常写作都不被挡(
    app: FastAPI,
    guests: list[httpx.AsyncClient],
    db_session: AsyncSession,
) -> None:
    """Five writers, each with two windows that save while an image uploads, and a like and a
    favorite at the same time."""
    app.state.settings.reactions_enabled = True
    await make_post(db_session, "live", published_at=datetime(2029, 1, 1, tzinfo=UTC))

    async def window(client: httpx.AsyncClient) -> list[int]:
        post_id, codes = str(uuid.uuid4()), []
        codes.append(
            (await client.post(f"{_ADMIN}/posts", json={"id": post_id, "title": ""})).status_code
        )
        for version in range(1, 7):
            saved = {"version": version, "slug": "", "title": f"第{version}次", "summary": ""}
            response = await client.put(
                f"{_ADMIN}/posts/{post_id}", json=saved | {"bodyMarkdown": "正文"}
            )
            codes.append(response.status_code)
        return codes

    async def writer(client: httpx.AsyncClient) -> list[int]:
        first, second, image = await asyncio.gather(window(client), window(client), _put(client))
        pair = await asyncio.gather(_react(client, "like"), _react(client, "favorite"))
        return [*first, *second, image.status_code, *(r.status_code for r in pair)]

    answers = await asyncio.gather(*(writer(client) for client in guests[:5]))

    saves = [200] * 6
    assert answers == [[201, *saves, 201, *saves, 201, 200, 200]] * 5
    await _assert_none_held(app)


def test_同时进行的写请求上限__应用里的数字(app: FastAPI) -> None:
    places = app.state.write_places

    assert (places.per_key, places.total, places.wait_seconds) == (3, 4, 5)


@pytest.mark.parametrize("end", ["成功", "被拒绝", "程序出错", "任务被取消"])
@pytest.mark.parametrize(
    "send", [_create, _leave, _erase], ids=["新建", "退出写作", "删除读者数据"]
)
async def test_同时进行的写请求上限__怎样结束都归还(
    app: FastAPI,
    guests: list[httpx.AsyncClient],
    under_way: _UnderWay,
    monkeypatch: pytest.MonkeyPatch,
    send: Send,
    end: str,
) -> None:
    reached, never = asyncio.Event(), asyncio.Event()

    async def broken(session: AsyncSession, *_: object, **__: object) -> None:
        await session.connection()
        reached.set()
        if end == "任务被取消":
            await never.wait()
        raise RuntimeError("gone")

    if end in ("程序出错", "任务被取消"):
        monkeypatch.setattr(AdminService, "create", lambda self, _: broken(self.session))
        monkeypatch.setattr(service, "leave", broken)
        monkeypatch.setattr(data_service, "erase_own_data", broken)
    client = guests[0]
    if end == "被拒绝":
        # the token is good and the account is not: the guard itself refuses
        assert (await under_way.notice(_GUESTS[0])).status_code == 204

    request = under_way.start(send(client, 1))
    if end == "任务被取消":
        await reached.wait()
        request.cancel()
        await asyncio.wait([request])
        assert request.cancelled()
    else:
        expected = {"成功": {201, 204}, "被拒绝": {401}, "程序出错": {500}}[end]
        assert (await request).status_code in expected

    await _assert_none_held(app)


async def test_同时进行的写请求上限__站长和注销通知不受限(
    app: FastAPI,
    author: httpx.AsyncClient,
    guests: list[httpx.AsyncClient],
    under_way: _UnderWay,
) -> None:
    places = app.state.write_places
    for account in ("x", "x", "y", "y"):
        assert await places.enter(account)

    async with asyncio.timeout(_SOON):
        owner = await asyncio.gather(*(_create(author, n) for n in range(8)))
        erased = await _erase(author, 0)
        left = await _leave(author)
        noticed = await under_way.notice(_GUESTS[0])

    assert {response.status_code for response in owner} == {201}
    assert (erased.status_code, noticed.status_code) == (204, 204)
    assert left.json()["code"] == "owner_cannot_leave"
    for account in ("x", "x", "y", "y"):
        places.leave(account)
    await _assert_none_held(app)


async def test_账号注销后处理作者内容__本人后来的写请求排在通知后面(
    app: FastAPI,
    guests: list[httpx.AsyncClient],
    db_session: AsyncSession,
    under_way: _UnderWay,
) -> None:
    """However long the account goes on writing, the notice waits for those before it only. Told
    by who comes first, not by a clock: a write let past the notice would be stored."""
    upload = await under_way.storing(guests[0])
    notice = under_way.notice(_GUESTS[0])
    await _waiting_for_a_lock(db_session, 1)

    later = [under_way.start(_create(guests[0], n)) for n in range(2)]
    await _until(lambda: app.state.write_places._taken[_GUESTS[0]] == 2)
    await _waiting_for_a_lock(db_session, 3)
    assert not any(task.done() for task in (upload, notice, *later))

    await under_way.release()
    assert (upload.result().status_code, notice.result().status_code) == (201, 204)
    assert [task.result().status_code for task in later] == [401, 401]
    assert not any(rows_of(await stored_rows(db_session), _GUESTS[0]).values())
    await _assert_none_held(app)


async def test_同时进行的写请求上限__归还名额时已经放开连接(
    app: FastAPI, guests: list[httpx.AsyncClient], monkeypatch: pytest.MonkeyPatch
) -> None:
    """Writes that commit nothing: their connection would otherwise go back only later, and the
    next write would take one more."""
    places = app.state.write_places
    used: list[int] = []
    leave = places.leave

    def watched(key: str) -> None:
        used.append(_connections(app))
        leave(key)

    monkeypatch.setattr(places, "leave", watched)
    missing = f"{_ADMIN}/posts/{uuid.uuid4()}"
    saved = {"version": 1, "slug": "", "title": "", "summary": "", "bodyMarkdown": ""}

    answers = [
        await guests[0].put(missing, json=saved),
        await guests[0].post(f"{missing}/withdraw", json={"version": 1}),
        await guests[0].post(f"{missing}/delete", json={"version": 1}),
    ]

    assert [answer.status_code for answer in answers] == [404] * 3
    assert used == [0] * 3


async def test_账号注销后处理作者内容__等旧文件清理时什么都还没锁住(
    guests: list[httpx.AsyncClient], db_session: AsyncSession, under_way: _UnderWay
) -> None:
    """The notice waits for its turn before it touches anything: cleaning up after a delete takes
    the writer's lock first, as every other write does."""
    at = datetime(2029, 1, 1, tzinfo=UTC)
    await make_post(db_session, "live", published_at=at, user_id=_GUESTS[0])
    await under_way.cleaning_up(guests[0], await _ready_for(guests[0], "delete"))
    notice = under_way.notice(_GUESTS[0])
    await asyncio.sleep(0.5)
    assert not notice.done()

    writer = select(AuthorAccount.user_id).where(AuthorAccount.user_id == _GUESTS[0])
    post = select(Post.id).where(Post.user_id == _GUESTS[0])
    # either raises when the notice has the row already
    assert await db_session.scalar(writer.with_for_update(read=True, nowait=True)) is not None
    assert await db_session.scalar(post.with_for_update(nowait=True)) is not None
    await db_session.rollback()

    await under_way.release()
    assert notice.result().status_code == 204

"""Leaving and the deletion notice while other people's images are stuck (update-guest-limits
design D15). Neither queues: each waits only for its own account's write that is under way.

Real PostgreSQL; the bucket is moto's, behind an endpoint that does not resolve.
"""

from __future__ import annotations

import asyncio
import uuid
from collections.abc import AsyncIterator, Coroutine
from datetime import UTC, datetime
from typing import Any

import httpx
import pytest
from fastapi import FastAPI
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from app.content.author_data import repositories, service
from app.content.media import changes
from tests.integration.admin_client import same_app_client
from tests.integration.author_content import (
    AT,
    OWNED,
    Rows,
    add_reviews,
    image_row,
    rows_of,
    stored_rows,
    working_copy,
)
from tests.integration.posts_factory import make_post, make_profile
from tests.integration.test_account_events import _URL, _bearer, _event
from tests.integration.test_media_in_flight import (
    _GUESTS,
    _change,
    _objects,
    _put,
    _ready_for,
    _start_stuck,
    _StuckStorage,
    _until,
    guests,
    storage,
)
from tests.integration.test_media_serving import app, author, bucket

__all__ = ["app", "author", "bucket", "guests", "storage"]  # fixtures

# neither the spec nor the docs name the time the notice has; this is the tests' own (D15)
_SOON = 2
_LEAVE = "/api/v1/admin/my-data/leave"
_WAYS = ["注销通知", "退出写作"]


class _Stuck:
    """Requests left under way. Released and awaited at the end, also when the test fails: a
    request left holding its locks would stop the next test's cleanup."""

    def __init__(self, app: FastAPI, session: AsyncSession, storage: _StuckStorage) -> None:
        self.app = app
        self.session = session
        self.storage = storage
        self.tasks: list[asyncio.Task[httpx.Response]] = []

    def start(self, request: Coroutine[Any, Any, httpx.Response]) -> asyncio.Task[httpx.Response]:
        task = asyncio.create_task(request)
        self.tasks.append(task)
        return task

    async def writing(self, client: httpx.AsyncClient) -> asyncio.Task[httpx.Response]:
        """An upload that holds its turn, the guests' lock and its writer's row."""
        task = _start_stuck(client, self.storage)
        self.tasks.append(task)
        await _until(lambda: bool(self.storage.writing))
        return task

    async def waiting_for_a_lock(self, count: int) -> None:
        query = text("SELECT count(*) FROM pg_locks WHERE NOT granted")
        for _ in range(1000):  # about ten seconds
            found = (await self.session.execute(query)).scalar_one()
            await self.session.rollback()
            if found == count:
                return
            await asyncio.sleep(0.01)
        pytest.fail("nobody waits for the lock")

    async def queued_for_a_turn(self, count: int) -> None:
        await _until(lambda: _queued(self.app) == count)

    async def release(self) -> None:
        self.storage.released.set()
        async with asyncio.timeout(20):
            await asyncio.gather(*self.tasks, return_exceptions=True)


@pytest.fixture
async def stuck(
    app: FastAPI,
    author: httpx.AsyncClient,
    guests: list[httpx.AsyncClient],
    db_session: AsyncSession,
    storage: _StuckStorage,
    monkeypatch: pytest.MonkeyPatch,
) -> AsyncIterator[_Stuck]:
    # queued deletes and restores must not give up while a test looks on
    monkeypatch.setattr(changes, "QUEUE_SECONDS", 60)
    monkeypatch.setattr(changes, "COMMIT_SECONDS", 60)
    held = _Stuck(app, db_session, storage)
    yield held
    await held.release()


@pytest.fixture
def answer_only(monkeypatch: pytest.MonkeyPatch) -> None:
    """Leaving moves files after its answer is sent, and the test client waits for that too: left
    out where the time to the answer is measured. The test of the sweep runs it."""

    async def later(*_: object) -> None:
        return

    monkeypatch.setattr(service, "sweep_once", later)


def _queued(app: FastAPI) -> int:
    return len(app.state.image_work._waiters or ())


def _slots(app: FastAPI) -> tuple[set[str], set[str], int, int]:
    state = app.state
    return (
        set(state.upload_slots._taken),
        set(state.image_change_slots._taken),
        state.image_work._value,
        _queued(app),
    )


async def _all_slots_stuck(stuck: _Stuck, guests: list[httpx.AsyncClient]) -> None:
    """Two being processed (one writing, one waiting for its lock); two uploads, a delete and a
    restore queued behind them. The seventh writer has nothing under way."""
    to_delete = await _ready_for(guests[4], "delete")
    to_restore = await _ready_for(guests[5], "restore")
    await stuck.writing(guests[0])
    stuck.start(_put(guests[1]))
    await stuck.waiting_for_a_lock(1)
    stuck.start(_put(guests[2]))
    stuck.start(_put(guests[3]))
    stuck.start(_change(guests[4], to_delete, "delete"))
    stuck.start(_change(guests[5], to_restore, "restore"))
    await stuck.queued_for_a_turn(4)


async def _end(app: FastAPI, way: str, account: str, client: httpx.AsyncClient) -> httpx.Response:
    """The account's deletion notice, as the login service sends it, or its own leaving."""
    if way == "退出写作":
        return await client.post(_LEAVE, json={"keepPublished": False, "confirm": True})
    async with same_app_client(app, sub=None) as login_service:
        return await login_service.post(_URL, headers=_bearer(_event(sub=account)))


async def _end_soon(
    app: FastAPI, way: str, account: str, client: httpx.AsyncClient
) -> httpx.Response:
    async with asyncio.timeout(_SOON):
        return await _end(app, way, account, client)


async def _seed(session: AsyncSession, client: httpx.AsyncClient, account: str) -> uuid.UUID:
    """Something of each kind of the account's, and one image that really is in the bucket."""
    media_id = uuid.uuid4()
    assert (await _put(client, media_id)).status_code == 201
    await make_profile(session, "bing", "丙笔名", user_id=account, bio="简介")
    await make_post(session, "bing-live", published_at=AT, body="正文", user_id=account)
    session.add_all([working_copy(account), image_row(account, deleted_at=AT)])
    await session.commit()
    await add_reviews(session, account)
    rows = await stored_rows(session)
    assert all(rows_of(rows, account)[name] for name in OWNED)
    return media_id


def _assert_nothing_left(rows: Rows, account: str) -> None:
    assert not any(rows_of(rows, account).values())


@pytest.mark.usefixtures("answer_only")
@pytest.mark.parametrize("way", _WAYS)
async def test_别人传图不挡住站长__名额全卡住时没有在途请求的作者两秒内退出和注销(
    app: FastAPI,
    guests: list[httpx.AsyncClient],
    db_session: AsyncSession,
    stuck: _Stuck,
    way: str,
) -> None:
    await _seed(db_session, guests[6], _GUESTS[6])
    await _all_slots_stuck(stuck, guests)
    before = _slots(app)
    assert before[2:] == (0, 4)

    response = await _end_soon(app, way, _GUESTS[6], guests[6])

    assert response.status_code == 204, response.text
    _assert_nothing_left(await stored_rows(db_session), _GUESTS[6])
    assert _slots(app) == before
    assert not any(task.done() for task in stuck.tasks)


@pytest.mark.usefixtures("answer_only")
@pytest.mark.parametrize("who", ["正在等媒体锁", "排队等名额"])
@pytest.mark.parametrize(
    ("way", "status", "code"),
    [("注销通知", 401, "unauthenticated"), ("退出写作", 403, "not_author")],
)
async def test_账号注销后处理作者内容_退出写作__图片还没轮到时两秒内完成之后什么都不存(
    app: FastAPI,
    guests: list[httpx.AsyncClient],
    db_session: AsyncSession,
    bucket: Any,
    stuck: _Stuck,
    way: str,
    status: int,
    code: str,
    who: str,
) -> None:
    first = await stuck.writing(guests[0])
    second = stuck.start(_put(guests[1]))
    await stuck.waiting_for_a_lock(1)
    third = stuck.start(_put(guests[2]))
    await stuck.queued_for_a_turn(1)
    index, upload = (1, second) if who == "正在等媒体锁" else (2, third)

    response = await _end_soon(app, way, _GUESTS[index], guests[index])

    assert response.status_code == 204, response.text
    assert not upload.done()
    await stuck.release()
    refused = upload.result()
    assert (refused.status_code, refused.json()["code"]) == (status, code), refused.text
    other = third if upload is second else second
    assert (first.result().status_code, other.result().status_code) == (201, 201)
    rows = await stored_rows(db_session)
    _assert_nothing_left(rows, _GUESTS[index])
    # only the two others' images, as rows and as objects
    assert len(rows["media"]) == len(_objects(bucket)) == 2
    assert _slots(app) == (set(), set(), 2, 0)


@pytest.mark.parametrize("way", _WAYS)
async def test_账号注销后处理作者内容_退出写作__本人的图正在存储时先等它写完(
    app: FastAPI,
    guests: list[httpx.AsyncClient],
    db_session: AsyncSession,
    stuck: _Stuck,
    way: str,
) -> None:
    await _seed(db_session, guests[0], _GUESTS[0])
    upload = await stuck.writing(guests[0])

    ending = stuck.start(_end(app, way, _GUESTS[0], guests[0]))
    await stuck.waiting_for_a_lock(1)
    await asyncio.sleep(0.5)
    assert not ending.done()

    await stuck.release()

    assert upload.result().status_code == 201
    assert ending.result().status_code == 204, ending.result().text
    rows = await stored_rows(db_session)
    _assert_nothing_left(rows, _GUESTS[0])
    # the one that was being stored went too
    assert len(rows["media"]) == 3
    assert all(row["deleted_at"] for row in rows["media"])


@pytest.mark.usefixtures("answer_only")
@pytest.mark.parametrize("way", _WAYS)
async def test_账号注销后处理作者内容_退出写作__清理中途出错什么都不改再发成功(
    app: FastAPI,
    guests: list[httpx.AsyncClient],
    db_session: AsyncSession,
    stuck: _Stuck,
    monkeypatch: pytest.MonkeyPatch,
    way: str,
) -> None:
    await _seed(db_session, guests[6], _GUESTS[6])
    await _all_slots_stuck(stuck, guests)
    before = await stored_rows(db_session)
    real = repositories.delete_member

    async def _fail(session: AsyncSession, user_id: str) -> None:
        await real(session, user_id)  # the last statement ran, and nothing is committed
        raise RuntimeError("database gone")

    with monkeypatch.context() as broken:
        broken.setattr(repositories, "delete_member", _fail)
        failed = await _end_soon(app, way, _GUESTS[6], guests[6])

    assert failed.status_code == 500
    assert await stored_rows(db_session) == before
    again = await _end_soon(app, way, _GUESTS[6], guests[6])
    assert again.status_code == 204, again.text
    _assert_nothing_left(await stored_rows(db_session), _GUESTS[6])


@pytest.mark.parametrize("way", _WAYS)
async def test_账号注销后处理作者内容_退出写作__名额全占时提交后的清扫仍移走文件且不占名额(
    app: FastAPI,
    guests: list[httpx.AsyncClient],
    db_session: AsyncSession,
    bucket: Any,
    stuck: _Stuck,
    way: str,
) -> None:
    media_id = await _seed(db_session, guests[6], _GUESTS[6])
    await _all_slots_stuck(stuck, guests)
    original, trash = f"media/{media_id.hex}.png", f"trash/{media_id.hex}.png"
    assert original in _objects(bucket)
    before = _slots(app)

    # leaving sweeps by itself after its answer; a notice leaves it to the app's hourly pass. The
    # bound is only against a pass that waits for a turn, which none would give back
    async with asyncio.timeout(20):
        response = await _end(app, way, _GUESTS[6], guests[6])
        assert response.status_code == 204, response.text
        if way == "注销通知":
            await service.sweep_removed_media(
                app.state.session_factory, app.state.storage, datetime.now(UTC)
            )

    assert original not in _objects(bucket)
    assert trash in _objects(bucket)
    assert _slots(app) == before


async def test_账号注销后处理作者内容__注销提交后写请求计数里没有该账号(
    app: FastAPI, guests: list[httpx.AsyncClient], db_session: AsyncSession
) -> None:
    for index in (0, 1):
        assert (await _put(guests[index])).status_code == 201
    counted = app.state.write_rate._counters
    assert list(counted) == _GUESTS[:2]

    response = await _end(app, "注销通知", _GUESTS[0], guests[0])

    assert response.status_code == 204, response.text
    assert list(counted) == [_GUESTS[1]]

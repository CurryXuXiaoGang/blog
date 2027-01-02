"""The site owner stops one account from writing, and lets it back. Each race is forced, in both
orders: a stop and a write never run in the middle of each other (add-open-writing D8)."""

from __future__ import annotations

import asyncio
from collections.abc import AsyncIterator
from datetime import UTC, datetime, timedelta

import httpx
import pytest
from fastapi import FastAPI
from sqlalchemy import select, text
from sqlalchemy.ext.asyncio import AsyncSession

from app.content.author_data import service
from app.content.review.models import PostReview
from app.core import admin
from app.core.readers import lock_account, refuse_deleted
from app.core.writers import resume_writing, stop_writing
from tests.integration.admin_client import (
    AUTHOR,
    STRANGER,
    WRITER,
    WRITER_B,
    add_writer,
    same_app_client,
    seen_of,
)
from tests.integration.author_content import (
    BIO,
    PEN_NAME,
    seed_writer,
    stored_rows,
    take_deletion_markers,
)
from tests.integration.overlap import overlapped
from tests.integration.test_author_leave import (
    _ADMIN,
    _BODY,
    _DELETE_ALL,
    _LEAVE,
    _WRITES,
    _create,
    _leave,
    _notify_deleted,
    _prepared,
    app,
    bucket,
    writer,
)

__all__ = ["app", "bucket", "writer"]  # fixtures

_REVIEWS = f"{_ADMIN}/reviews"
_SECOND = datetime(2027, 1, 5, 6, 3, 22, tzinfo=UTC)
_NOW = _SECOND + timedelta(microseconds=987654)


@pytest.fixture
async def owner(writer: httpx.AsyncClient, app: FastAPI) -> AsyncIterator[httpx.AsyncClient]:
    """The site owner, in the app that `writer` keeps running."""
    async with same_app_client(app, sub=AUTHOR) as client:
        yield client


async def _stop(app: FastAPI, user_id: str = WRITER, now: datetime = _NOW) -> datetime | None:
    """In a transaction of its own, as the console will."""
    async with app.state.session_factory() as session:
        stopped_at: datetime | None = await stop_writing(session, user_id, now)
        await session.commit()
    return stopped_at


async def _resume(app: FastAPI, stopped_at: datetime) -> bool:
    async with app.state.session_factory() as session:
        resumed = await resume_writing(session, stopped_at)
        await session.commit()
    return resumed


async def _stops(session: AsyncSession) -> dict[str, datetime]:
    rows = (await stored_rows(session))["writing_stops"]
    return {row["user_id"]: row["stopped_at"] for row in rows}


def _assert_stopped(response: httpx.Response, stopped_at: datetime = _SECOND) -> None:
    assert response.status_code == 403, response.text
    body = response.json()
    assert body["code"] == "writing_stopped"
    assert body["params"] == {"stoppedAt": int(stopped_at.timestamp()), "canLeave": 1}


async def _submissions(
    writer: httpx.AsyncClient, session: AsyncSession, *slugs: str
) -> dict[str, str]:
    """A new post at each address waits for the site owner; where the review of each is."""
    reviews = {}
    for slug in slugs:
        post_id = await _create(writer, slug, _BODY)
        sent = await writer.post(f"{_ADMIN}/posts/{post_id}/submit", json={"version": 1})
        assert sent.status_code == 200, sent.text
        submission = select(PostReview.submission_id).where(PostReview.post_id == post_id)
        reviews[slug] = f"{_REVIEWS}/{await session.scalar(submission)}"
    await session.rollback()
    return reviews


async def _decide(owner: httpx.AsyncClient, decision: str, review: str) -> httpx.Response:
    # what the owner reads with a post of `seed_writer`, and sends back with the approval
    body = (
        {"reason": "请注明出处"}
        if decision == "return"
        else {"profileSeen": seen_of("linyi", PEN_NAME, BIO)}
    )
    return await owner.post(f"{review}/{decision}", json=body)


# -- what a stop keeps --


async def test_停写的人不能重新开始__时间取整到秒_再停一次还是原来的时间(
    app: FastAPI, writer: httpx.AsyncClient, db_session: AsyncSession
) -> None:
    await add_writer(db_session, WRITER)

    first = await _stop(app)
    again = await _stop(app, now=_NOW + timedelta(hours=1))

    assert first == again == _SECOND
    assert await _stops(db_session) == {WRITER: _SECOND}
    _assert_stopped(await writer.get(f"{_ADMIN}/posts"))


async def test_停写的人不能重新开始__同一秒停几个人时间各不相同(
    app: FastAPI, writer: httpx.AsyncClient, db_session: AsyncSession
) -> None:
    for user_id in (WRITER, WRITER_B, STRANGER):
        await add_writer(db_session, user_id)

    # the second after is taken first, so that one step on is not always enough
    later = await _stop(app, STRANGER, _NOW + timedelta(seconds=1))
    first = await _stop(app, WRITER, _NOW)
    second = await _stop(app, WRITER_B, _NOW)

    assert (first, later, second) == tuple(_SECOND + timedelta(seconds=n) for n in range(3))
    assert await _stops(db_session) == {WRITER: first, STRANGER: later, WRITER_B: second}


async def test_停写的人不能重新开始__两个人同时被停(
    app: FastAPI, writer: httpx.AsyncClient, db_session: AsyncSession
) -> None:
    for user_id in (WRITER, WRITER_B):
        await add_writer(db_session, user_id)

    # the first has chosen its second and is held before it is stored
    stopped = await overlapped(
        db_session, _stop(app, WRITER), _stop(app, WRITER_B), table="writing_stops"
    )

    assert stopped == [_SECOND, _SECOND + timedelta(seconds=1)]
    assert await _stops(db_session) == dict(zip((WRITER, WRITER_B), stopped, strict=True))


async def test_停写的人不能重新开始__同一个人同时被停两次(
    app: FastAPI, writer: httpx.AsyncClient, db_session: AsyncSession
) -> None:
    await add_writer(db_session, WRITER)

    stopped = await overlapped(
        db_session,
        _stop(app),
        _stop(app, now=_NOW + timedelta(seconds=5)),
        table="writing_stops",
    )

    assert stopped == [_SECOND, _SECOND]
    assert await _stops(db_session) == {WRITER: _SECOND}


@pytest.mark.parametrize("who", ["没开始过", "已退出", "已注销"])
async def test_停写的人不能重新开始__名单里没有就什么都不写(
    app: FastAPI, writer: httpx.AsyncClient, db_session: AsyncSession, who: str
) -> None:
    if who != "没开始过":
        await seed_writer(db_session)
    if who == "已退出":
        await _leave(writer)
    if who == "已注销":
        assert (await _notify_deleted(writer)).status_code == 204

    assert await _stop(app) is None

    rows = await stored_rows(db_session)
    assert rows["writing_stops"] == []
    take_deletion_markers(rows)
    assert WRITER not in repr(rows)


async def test_停写的人不能重新开始__停写与恢复都由调用的人提交(
    app: FastAPI, writer: httpx.AsyncClient, db_session: AsyncSession
) -> None:
    await add_writer(db_session, WRITER)
    async with app.state.session_factory() as session:
        assert await stop_writing(session, WRITER, _NOW) == _SECOND
    assert await _stops(db_session) == {}

    await _stop(app)
    async with app.state.session_factory() as session:
        assert await resume_writing(session, _SECOND) is True
    assert await _stops(db_session) == {WRITER: _SECOND}


# -- letting back --


async def test_停写的人不能重新开始__恢复删掉整行(
    app: FastAPI, writer: httpx.AsyncClient, db_session: AsyncSession
) -> None:
    for user_id in (WRITER, WRITER_B):
        await add_writer(db_session, user_id)
    stopped_at, other = await _stop(app), await _stop(app, WRITER_B)
    assert stopped_at and other

    assert await _resume(app, stopped_at) is True

    assert await _stops(db_session) == {WRITER_B: other}
    assert (await writer.get(f"{_ADMIN}/posts")).status_code == 200
    await _create(writer, "w", _BODY)
    # gone, so there is nothing to let back a second time
    assert await _resume(app, stopped_at) is False


async def test_停写的人不能重新开始__没有的时间不能恢复(
    app: FastAPI, writer: httpx.AsyncClient, db_session: AsyncSession
) -> None:
    await add_writer(db_session, WRITER)
    await _stop(app)

    assert await _resume(app, _SECOND + timedelta(seconds=1)) is False

    assert await _stops(db_session) == {WRITER: _SECOND}


async def test_停写的人不能重新开始__退出以后也能恢复(
    app: FastAPI, writer: httpx.AsyncClient, db_session: AsyncSession
) -> None:
    await seed_writer(db_session)
    await _stop(app)
    await _leave(writer)
    assert await _stops(db_session) == {WRITER: _SECOND}

    assert await _resume(app, _SECOND) is True

    assert WRITER not in repr(await stored_rows(db_session))


# -- at the same time as something else of the account --


@pytest.mark.parametrize("write", _WRITES)
async def test_停写的人不能重新开始__与写请求同时到达_写在前(
    app: FastAPI, writer: httpx.AsyncClient, db_session: AsyncSession, write: str
) -> None:
    await seed_writer(db_session)
    send = await _prepared(app, writer, write)

    written, stopped = await overlapped(db_session, send(), _stop(app), table=_WRITES[write])

    assert written.is_success, written.text
    assert stopped == _SECOND
    _assert_stopped(await send())


@pytest.mark.parametrize("write", _WRITES)
async def test_停写的人不能重新开始__与写请求同时到达_停写在前(
    app: FastAPI, writer: httpx.AsyncClient, db_session: AsyncSession, write: str
) -> None:
    await seed_writer(db_session)
    send = await _prepared(app, writer, write)
    before = await stored_rows(db_session)

    # the stop is held before it is stored: the write passes the guard, which cannot see it yet
    stopped, written = await overlapped(db_session, _stop(app), send(), table="writing_stops")

    assert stopped == _SECOND
    _assert_stopped(written)
    after = await stored_rows(db_session)
    assert after.pop("writing_stops") == [{"user_id": WRITER, "stopped_at": _SECOND}]
    assert before.pop("writing_stops") == []
    assert after == before


async def test_开始_退出_注销与停写互斥__停写等注销通知处理完(
    app: FastAPI, writer: httpx.AsyncClient, db_session: AsyncSession
) -> None:
    await seed_writer(db_session)

    # the notice is held while it marks the account, with the writer's row neither locked nor gone
    notified, stopped = await overlapped(
        db_session, _notify_deleted(writer), _stop(app), table="deleted_accounts"
    )

    assert notified.status_code == 204, notified.text
    assert stopped is None
    rows = await stored_rows(db_session)
    assert take_deletion_markers(rows) == [WRITER]
    assert WRITER not in repr(rows)


async def test_开始_退出_注销与停写互斥__恢复先拿账号锁(
    app: FastAPI, writer: httpx.AsyncClient, db_session: AsyncSession
) -> None:
    await add_writer(db_session, WRITER)
    await _stop(app)
    await lock_account(db_session, WRITER)

    resuming = asyncio.ensure_future(_resume(app, _SECOND))
    waiting = text("SELECT count(*) FROM pg_locks WHERE NOT granted")
    for _ in range(1000):  # about ten seconds
        if resuming.done() or (await db_session.execute(waiting)).scalar_one():
            break
        await asyncio.sleep(0.01)
    went_ahead = resuming.done()
    await db_session.rollback()

    assert await resuming is True
    assert not went_ahead
    assert await _stops(db_session) == {}


@pytest.mark.parametrize("stopped", [True, False], ids=["停写后退出", "只退出"])
async def test_停写的人不能重新开始__放行之后处理之前退出(
    app: FastAPI,
    writer: httpx.AsyncClient,
    db_session: AsyncSession,
    monkeypatch: pytest.MonkeyPatch,
    stopped: bool,
) -> None:
    await seed_writer(db_session)
    send = await _prepared(app, writer, "save")

    async def gone_just_after(session: AsyncSession, user_id: str) -> None:
        await refuse_deleted(session, user_id)
        if stopped:
            await _stop(app)
        async with app.state.session_factory() as leaving:
            await service.leave(leaving, user_id, keep_published=False)

    # the guard's own question alone
    with monkeypatch.context() as patched:
        patched.setattr(admin, "refuse_deleted", gone_just_after)
        refused = await send()

    if stopped:
        assert (refused.status_code, refused.json()["code"]) == (403, "writing_stopped")
        assert refused.json()["params"] == {"stoppedAt": int(_SECOND.timestamp()), "canLeave": 0}
    else:
        assert (refused.status_code, refused.json()["code"]) == (403, "not_author")
    rows = await stored_rows(db_session)
    assert rows.pop("writing_stops") == (
        [{"user_id": WRITER, "stopped_at": _SECOND}] if stopped else []
    )
    assert WRITER not in repr(rows)


# -- what was handed in before --


@pytest.mark.parametrize("closed", [False, True], ids=["开关开", "开关随后关掉"])
async def test_停写的人不能重新开始__停写的人的提交仍在待审核列表(
    app: FastAPI,
    writer: httpx.AsyncClient,
    owner: httpx.AsyncClient,
    db_session: AsyncSession,
    closed: bool,
) -> None:
    await seed_writer(db_session)
    reviews = await _submissions(writer, db_session, "one", "two")
    await _stop(app)
    app.state.settings.open_writing_enabled = not closed

    listed = (await owner.get(_REVIEWS)).json()
    approved = await _decide(owner, "approve", reviews["one"])
    returned = await _decide(owner, "return", reviews["two"])

    assert listed["total"] == 2
    assert {f"{_REVIEWS}/{item['submissionId']}" for item in listed["items"]} == set(
        reviews.values()
    )
    assert approved.status_code == 200, approved.text
    assert returned.status_code == 204, returned.text
    async with same_app_client(app, sub=None) as reader:
        assert (await reader.get("/api/v1/posts/one")).status_code == 200
        assert (await reader.get("/api/v1/posts/two")).status_code == 404
        # its author's page stays as well
        assert (await reader.get("/api/v1/authors/linyi")).status_code == 200
    _assert_stopped(await writer.get(f"{_ADMIN}/posts"))


async def test_停写的人不能重新开始__只关掉开关时提交也照常审核(
    app: FastAPI, writer: httpx.AsyncClient, owner: httpx.AsyncClient, db_session: AsyncSession
) -> None:
    await seed_writer(db_session)
    reviews = await _submissions(writer, db_session, "one", "two")
    app.state.settings.open_writing_enabled = False

    assert (await owner.get(_REVIEWS)).json()["total"] == 2
    assert (await _decide(owner, "approve", reviews["one"])).status_code == 200
    assert (await _decide(owner, "return", reviews["two"])).status_code == 204


@pytest.mark.parametrize("decision", ["approve", "return"])
@pytest.mark.parametrize("stop_first", [True, False], ids=["停写在前", "站长在前"])
async def test_停写的人不能重新开始__停写与站长处理同时到达(
    app: FastAPI,
    writer: httpx.AsyncClient,
    owner: httpx.AsyncClient,
    db_session: AsyncSession,
    stop_first: bool,
    decision: str,
) -> None:
    await seed_writer(db_session)
    review = (await _submissions(writer, db_session, "one"))["one"]
    stop, decide = _stop(app), _decide(owner, decision, review)

    answers = await overlapped(
        db_session,
        *((stop, decide) if stop_first else (decide, stop)),
        table="writing_stops" if stop_first else "post_reviews",
    )

    stopped, decided = answers if stop_first else reversed(answers)
    assert stopped == _SECOND
    assert decided.is_success, decided.text


@pytest.mark.parametrize("decision", ["approve", "return"])
async def test_停写的人不能重新开始__站长处理时被停写的作者刚退出(
    app: FastAPI,
    writer: httpx.AsyncClient,
    owner: httpx.AsyncClient,
    db_session: AsyncSession,
    decision: str,
) -> None:
    await seed_writer(db_session)
    review = (await _submissions(writer, db_session, "one"))["one"]
    await _stop(app)

    # leaving is held at its last statement: everything is removed and nothing committed
    left, decided = await overlapped(
        db_session,
        writer.post(_LEAVE, json=_DELETE_ALL),
        _decide(owner, decision, review),
        table="authors",
    )

    assert left.status_code == 204, left.text
    assert (decided.status_code, decided.json()["code"]) == (409, "review_gone"), decided.text

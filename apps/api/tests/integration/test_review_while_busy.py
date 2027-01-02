"""The site owner decides while the writer's image is stuck in storage, or a place is taken: what
add-post-review (design D22) and update-guest-limits (D16, D17) do together.

Real PostgreSQL; the bucket is moto's, behind an endpoint that does not resolve.
"""

from __future__ import annotations

import asyncio
import logging
import uuid
from collections.abc import AsyncIterator
from datetime import UTC, datetime
from typing import Any

import httpx
import pytest
from fastapi import FastAPI
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.content.authors.models import AuthorProfile
from app.content.models import PostWorkingCopy
from app.content.review import service
from app.core.quota import KeyedWindowCounter, lock_quota
from app.core.writers import stop_writing
from tests.integration.admin_client import AUTHOR, same_app_client, seen_of
from tests.integration.author_content import stored_rows
from tests.integration.posts_factory import make_profile
from tests.integration.test_leave_while_busy import _WAYS, _end, _Stuck, answer_only, stuck
from tests.integration.test_media_in_flight import _GUESTS, guests, storage
from tests.integration.test_media_serving import app, author, bucket

__all__ = ["answer_only", "app", "author", "bucket", "guests", "storage", "stuck"]  # fixtures

_POSTS = "/api/v1/admin/posts"
_REVIEWS = "/api/v1/admin/reviews"
_LEAVING = "这位作者正在退出或注销，请稍后再试"

decisions = pytest.mark.parametrize("decision", ["approve", "return"])


@pytest.fixture(autouse=True)
async def _guest_profile(db_session: AsyncSession) -> None:
    """Of the writer whose post is decided on."""
    await make_profile(db_session, "guest", "客", user_id=_GUESTS[0])


@pytest.fixture
async def owner(author: httpx.AsyncClient, app: FastAPI) -> AsyncIterator[httpx.AsyncClient]:
    async with same_app_client(app, sub=AUTHOR) as client:
        yield client


async def _draft(writer: httpx.AsyncClient, slug: str = "waiting") -> str:
    post = {"id": str(uuid.uuid4()), "slug": slug, "title": "标题", "summary": "摘要"}
    created = await writer.post(_POSTS, json={**post, "bodyMarkdown": "正文"})
    assert created.status_code == 201, created.text
    return post["id"]


async def _submitted(writer: httpx.AsyncClient, owner: httpx.AsyncClient) -> tuple[str, str]:
    """A post of the writer's that waits, and where the owner decides on it."""
    post_id = await _draft(writer)
    sent = await writer.post(f"{_POSTS}/{post_id}/submit", json={"version": 1})
    assert sent.status_code == 200, sent.text
    (item,) = (await owner.get(_REVIEWS)).json()["items"]
    return post_id, f"{_REVIEWS}/{item['submissionId']}"


async def _decide(owner: httpx.AsyncClient, decision: str, review: str) -> httpx.Response:
    approval = {"profileSeen": seen_of("guest", "客")}
    body = {"reason": "请注明出处"} if decision == "return" else approval
    return await owner.post(f"{review}/{decision}", json=body)


def _refused(response: httpx.Response, status: int, code: str) -> dict[str, Any]:
    assert response.status_code == status, response.text
    problem: dict[str, Any] = response.json()
    assert problem["code"] == code
    return problem


def _connections(app: FastAPI) -> int:
    used: int = app.state.session_factory.kw["bind"].pool.checkedout()
    return used


def test_站长处理时不久等__最多五秒() -> None:
    assert service.LOCK_SECONDS == 5


@pytest.mark.usefixtures("answer_only")
@pytest.mark.parametrize("way", _WAYS)
@decisions
async def test_站长处理时不久等__作者正在退出_图片还卡在存储里(
    app: FastAPI,
    owner: httpx.AsyncClient,
    guests: list[httpx.AsyncClient],
    db_session: AsyncSession,
    stuck: _Stuck,
    monkeypatch: pytest.MonkeyPatch,
    way: str,
    decision: str,
) -> None:
    monkeypatch.setattr(service, "LOCK_SECONDS", 1)
    _, review = await _submitted(guests[0], owner)
    await stuck.writing(guests[0])
    ending = stuck.start(_end(app, way, _GUESTS[0], guests[0]))
    await stuck.waiting_for_a_lock(1)
    before = await stored_rows(db_session)
    connections = _connections(app)

    async with asyncio.timeout(20):  # no measure of speed
        refused = await _decide(owner, decision, review)

    problem = _refused(refused, 429, "writer_leaving")
    assert problem["message"] == _LEAVING
    assert (problem["retryAfterSeconds"], refused.headers["retry-after"]) == (5, "5")
    assert await stored_rows(db_session) == before
    # nothing of it goes on waiting, and its connection is back
    assert _connections(app) == connections
    await stuck.waiting_for_a_lock(1)
    assert not ending.done()

    await stuck.release()
    assert ending.result().status_code == 204
    _refused(await _decide(owner, decision, review), 409, "review_gone")


@decisions
async def test_站长处理时不久等__没有人在退出(
    owner: httpx.AsyncClient, guests: list[httpx.AsyncClient], stuck: _Stuck, decision: str
) -> None:
    _, review = await _submitted(guests[0], owner)
    await stuck.writing(guests[0])

    async with asyncio.timeout(20):  # no measure of speed
        decided = await _decide(owner, decision, review)

    assert decided.status_code == (200 if decision == "approve" else 204), decided.text


@decisions
async def test_站长处理时不久等__正在等一次停写(
    app: FastAPI,
    owner: httpx.AsyncClient,
    guests: list[httpx.AsyncClient],
    db_session: AsyncSession,
    stuck: _Stuck,
    monkeypatch: pytest.MonkeyPatch,
    decision: str,
) -> None:
    """A stop waits for the writer's image; the owner, behind it, is told of no leaving."""
    monkeypatch.setattr(service, "LOCK_SECONDS", 0.3)
    _, review = await _submitted(guests[0], owner)
    await stuck.writing(guests[0])

    async def stop() -> None:
        async with app.state.session_factory() as session:
            await stop_writing(session, _GUESTS[0], datetime(2027, 1, 5, tzinfo=UTC))
            await session.commit()

    stopping = asyncio.create_task(stop())
    await stuck.waiting_for_a_lock(1)
    before = await stored_rows(db_session)

    async with asyncio.timeout(3):
        refused = await _decide(owner, decision, review)

    assert _refused(refused, 429, "review_busy")["retryAfterSeconds"] == 5
    assert await stored_rows(db_session) == before
    await stuck.release()
    async with asyncio.timeout(10):
        await stopping
    assert (await _decide(owner, decision, review)).is_success


@decisions
async def test_站长处理时不久等__等的是别的(
    owner: httpx.AsyncClient,
    guests: list[httpx.AsyncClient],
    db_session: AsyncSession,
    monkeypatch: pytest.MonkeyPatch,
    decision: str,
) -> None:
    """Not said to be the writer's leaving when it is not."""
    monkeypatch.setattr(service, "LOCK_SECONDS", 0.3)
    post_id, review = await _submitted(guests[0], owner)
    query = select(PostWorkingCopy.id).where(PostWorkingCopy.id == uuid.UUID(post_id))
    await db_session.execute(query.with_for_update())

    try:
        async with asyncio.timeout(20):  # no measure of speed
            refused = await _decide(owner, decision, review)
    finally:
        await db_session.rollback()

    assert _refused(refused, 429, "review_busy")["retryAfterSeconds"] == 5
    assert (await _decide(owner, decision, review)).is_success


async def _stop_of_the_writer(owner: httpx.AsyncClient, session: AsyncSession) -> httpx.Response:
    query = select(AuthorProfile.id).where(AuthorProfile.user_id == _GUESTS[0])
    profile_id = await session.scalar(query)
    await session.rollback()
    async with asyncio.timeout(3):
        return await owner.post(
            "/api/v1/admin/site/writers/stop", json={"profileId": str(profile_id)}
        )


def _not_stopped(
    response: httpx.Response, code: str, message: str, caplog: pytest.LogCaptureFixture
) -> None:
    problem = _refused(response, 429, code)
    assert problem["message"] == message
    assert (problem["retryAfterSeconds"], response.headers["retry-after"]) == (5, "5")
    assert [r for r in caplog.records if r.name == "app.content.site_admin.service"] == []


async def test_停掉与恢复写作__作者的图片还卡在存储里(
    owner: httpx.AsyncClient,
    guests: list[httpx.AsyncClient],
    db_session: AsyncSession,
    stuck: _Stuck,
    monkeypatch: pytest.MonkeyPatch,
    caplog: pytest.LogCaptureFixture,
) -> None:
    monkeypatch.setattr(service, "LOCK_SECONDS", 1)
    caplog.set_level(logging.DEBUG)
    upload = await stuck.writing(guests[0])

    refused = await _stop_of_the_writer(owner, db_session)

    message = "还没有停掉：这位作者有操作没做完，请稍后再试"
    _not_stopped(refused, "writer_busy", message, caplog)
    assert (await stored_rows(db_session))["writing_stops"] == []
    # the write goes on to its end
    await stuck.release()
    assert upload.result().status_code == 201, upload.result().text


@pytest.mark.usefixtures("answer_only")
@pytest.mark.parametrize("way", _WAYS)
async def test_停掉与恢复写作__作者正在退出或注销(
    app: FastAPI,
    owner: httpx.AsyncClient,
    guests: list[httpx.AsyncClient],
    db_session: AsyncSession,
    stuck: _Stuck,
    monkeypatch: pytest.MonkeyPatch,
    caplog: pytest.LogCaptureFixture,
    way: str,
) -> None:
    monkeypatch.setattr(service, "LOCK_SECONDS", 1)
    caplog.set_level(logging.DEBUG)
    upload = await stuck.writing(guests[0])
    ending = stuck.start(_end(app, way, _GUESTS[0], guests[0]))
    await stuck.waiting_for_a_lock(1)

    refused = await _stop_of_the_writer(owner, db_session)

    _not_stopped(refused, "writer_leaving", _LEAVING, caplog)
    assert (await stored_rows(db_session))["writing_stops"] == []
    await stuck.release()
    assert upload.result().status_code == 201, upload.result().text
    assert ending.result().status_code == 204


async def test_停掉与恢复写作__等的是别的(
    app: FastAPI,
    owner: httpx.AsyncClient,
    guests: list[httpx.AsyncClient],
    db_session: AsyncSession,
    monkeypatch: pytest.MonkeyPatch,
    caplog: pytest.LogCaptureFixture,
) -> None:
    """Neither said to be the writer's work nor their leaving when it is neither."""
    monkeypatch.setattr(service, "LOCK_SECONDS", 0.3)
    caplog.set_level(logging.DEBUG)
    async with app.state.session_factory() as holding:  # a connection of its own
        await lock_quota(holding, "writing-stops")

        refused = await _stop_of_the_writer(owner, db_session)

    _not_stopped(refused, "review_busy", "有别的操作正在处理，请稍后再试", caplog)
    assert (await stored_rows(db_session))["writing_stops"] == []


async def test_站长处理时不久等__上限不留在连接上(
    app: FastAPI, owner: httpx.AsyncClient, guests: list[httpx.AsyncClient]
) -> None:
    """The pool gives the same connection to the next request, which has no such limit."""
    _, review = await _submitted(guests[0], owner)
    assert (await _decide(owner, "approve", review)).status_code == 200

    async with app.state.session_factory() as session:
        connection = await session.connection()
        left = await connection.exec_driver_sql("SHOW lock_timeout")
        assert left.scalar_one() == "0"


@pytest.mark.parametrize("action", ["submit", "withdraw"])
async def test_同时进行的写请求上限__提交和撤回也占名额(
    app: FastAPI, guests: list[httpx.AsyncClient], owner: httpx.AsyncClient, action: str
) -> None:
    """Refused before it counts as a submission, and nothing of the post changes."""
    now = datetime(2030, 1, 1, tzinfo=UTC)
    app.state.clock = lambda: now
    writer, account = guests[0], _GUESTS[0]
    if action == "submit":
        post_id = await _draft(writer)
    else:
        post_id, _ = await _submitted(writer, owner)
    rate = app.state.submit_rate = KeyedWindowCounter(1, 60)
    places = app.state.write_places
    for _ in range(places.per_key):
        assert await places.enter(account)
    before = (await writer.get(f"{_POSTS}/{post_id}")).json()

    refused = await writer.post(f"{_POSTS}/{post_id}/{action}", json={"version": 1})
    for _ in range(places.per_key):
        places.leave(account)

    _refused(refused, 429, "too_fast")
    assert (await writer.get(f"{_POSTS}/{post_id}")).json() == before
    assert rate.wait(account, now) == 0
    done = await writer.post(f"{_POSTS}/{post_id}/{action}", json={"version": 1})
    assert done.status_code == 200, done.text

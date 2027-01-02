"""The site owner sees who has started writing, stops one of them and lets them back (blog-admin).

Real PostgreSQL; the races are forced, in both orders.
"""

from __future__ import annotations

import asyncio
import logging
import uuid
from collections.abc import AsyncIterator
from datetime import UTC, datetime, timedelta
from typing import Any

import httpx
import pytest
from fastapi import FastAPI
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.content.authors.models import AuthorProfile
from app.content.review import service as review_service
from app.core.readers import lock_account
from app.core.writers import WritingStop
from tests.integration.admin_client import AUTHOR, WRITER, WRITER_B, add_writer, same_app_client
from tests.integration.author_content import seed_writer, stored_rows
from tests.integration.overlap import overlapped
from tests.integration.posts_factory import make_post, make_profile
from tests.integration.test_author_leave import (
    _ADMIN,
    _DELETE_ALL,
    _LEAVE,
    _notify_deleted,
    app,
    bucket,
    writer,
)
from tests.integration.test_start_writing import _FORM

__all__ = ["app", "bucket", "writer"]  # fixtures

_SITE = "/api/v1/admin/site"
_WRITERS = f"{_SITE}/writers"
_STOP = f"{_WRITERS}/stop"
_RESUME = f"{_WRITERS}/resume"
_LOGGER = "app.content.site_admin.service"
_NOW = datetime(2027, 1, 5, 6, 3, 22, 987654, tzinfo=UTC)
_STOPPED_AT = "2027-01-05T06:03:22Z"
_START = "/api/v1/me/writing"


@pytest.fixture
async def owner(writer: httpx.AsyncClient, app: FastAPI) -> AsyncIterator[httpx.AsyncClient]:
    """The site owner, in the app that `writer` keeps running."""
    app.state.clock = lambda: _NOW
    async with same_app_client(app, sub=AUTHOR) as client:
        yield client


async def _listed(client: httpx.AsyncClient, query: str = "") -> dict[str, Any]:
    response = await client.get(_WRITERS + query)
    assert response.status_code == 200, response.text
    body: dict[str, Any] = response.json()
    return body


async def _profile_id(session: AsyncSession, user_id: str | None) -> str:
    query = select(AuthorProfile.id).where(AuthorProfile.user_id.is_not_distinct_from(user_id))
    found = await session.scalar(query)
    await session.rollback()
    assert found
    return str(found)


async def _writer(session: AsyncSession, user_id: str = WRITER) -> str:
    """One who may be stopped: listed, with a profile; their profile's id."""
    await add_writer(session, user_id)
    handle, name = ("linyi", "林一") if user_id == WRITER else ("zhouer", "周二")
    await make_profile(session, handle, name, user_id=user_id)
    return await _profile_id(session, user_id)


async def _stop(client: httpx.AsyncClient, profile_id: str) -> httpx.Response:
    return await client.post(_STOP, json={"profileId": profile_id})


async def _resume(client: httpx.AsyncClient, stopped_at: str = _STOPPED_AT) -> httpx.Response:
    return await client.post(_RESUME, json={"stoppedAt": stopped_at})


def _refused(response: httpx.Response, status: int, code: str) -> None:
    assert (response.status_code, response.json()["code"]) == (status, code), response.text


def _logged(caplog: pytest.LogCaptureFixture) -> list[tuple[int, str]]:
    return [(r.levelno, r.getMessage()) for r in caplog.records if r.name == _LOGGER]


# The list


async def test_停掉与恢复写作__列表内容与分页(
    owner: httpx.AsyncClient, db_session: AsyncSession
) -> None:
    first = await _writer(db_session)
    await make_post(db_session, "one", published_at=_NOW, user_id=WRITER)
    await make_post(db_session, "two", published_at=_NOW, user_id=WRITER)
    await make_post(db_session, "off", status="unpublished", published_at=_NOW, user_id=WRITER)
    others = [f"user-{n}" for n in range(10)]
    for user_id in others:
        await add_writer(db_session, user_id)

    page = await _listed(owner)
    second = await _listed(owner, "?page=2")

    assert (page["total"], page["limit"], page["page"], page["pageSize"]) == (11, 200, 1, 10)
    assert page["listed"] == 11
    row = page["items"][0]
    since = datetime.fromisoformat(row.pop("since"))
    assert since.utcoffset() == timedelta(0)
    assert row == {
        "profileId": first,
        "name": "林一",
        "handle": "linyi",
        "posts": 2,
        "stoppedAt": None,
    }
    assert (len(page["items"]), len(second["items"])) == (10, 1)
    assert (await _listed(owner, "?page=99999999999999999999"))["items"] == []


async def test_停掉与恢复写作__没有资料的(
    owner: httpx.AsyncClient, db_session: AsyncSession
) -> None:
    await add_writer(db_session, WRITER)

    (row,) = (await _listed(owner))["items"]

    assert (row["profileId"], row["name"], row["handle"]) == (None, None, None)


async def test_停掉与恢复写作__还没有作者(owner: httpx.AsyncClient) -> None:
    body = await _listed(owner)

    assert (body["items"], body["listed"], body["total"], body["limit"]) == ([], 0, 0, 200)


async def test_停掉与恢复写作__响应里没有账号编号(
    owner: httpx.AsyncClient, db_session: AsyncSession
) -> None:
    profile_id = await _writer(db_session)
    await _writer(db_session, WRITER_B)

    answers = [await _stop(owner, profile_id), await owner.get(_WRITERS)]

    for answer in answers:
        assert answer.status_code == 200, answer.text
        assert WRITER not in answer.text
        assert WRITER_B not in answer.text


# Those who were stopped and have left come after the list, in the same pages


def _departed(stopped_at: str) -> dict[str, Any]:
    nothing = dict.fromkeys(("profileId", "name", "handle", "since", "posts"))
    return {**nothing, "stoppedAt": stopped_at}


def _time(n: int) -> str:
    return f"2027-01-04T00:00:{n:02d}Z"


async def _add_departed(session: AsyncSession, count: int) -> None:
    session.add_all(
        WritingStop(user_id=f"gone-{n}", stopped_at=datetime.fromisoformat(_time(n)))
        for n in range(count)
    )
    await session.commit()


def _kinds(page: dict[str, Any]) -> list[str]:
    """`listed` for one still on the list, else since when they were stopped."""
    return ["listed" if row["since"] else row["stoppedAt"] for row in page["items"]]


async def test_停掉与恢复写作__一页中间换成退出的人(
    owner: httpx.AsyncClient, db_session: AsyncSession
) -> None:
    await add_writer(db_session, WRITER)
    await add_writer(db_session, WRITER_B)
    await _add_departed(db_session, 4)

    first, second, past = [await _listed(owner, f"?page={n}&page_size=3") for n in (1, 2, 3)]

    assert _kinds(first) == ["listed", "listed", _time(0)]
    # a whole page of those who have left
    assert second["items"] == [_departed(_time(n)) for n in (1, 2, 3)]
    assert past["items"] == []
    for page in (first, second, past):
        assert (page["listed"], page["total"]) == (2, 6)


async def test_停掉与恢复写作__名单空着只有退出的人(
    owner: httpx.AsyncClient, db_session: AsyncSession
) -> None:
    await _add_departed(db_session, 11)

    first = await _listed(owner)
    second = await _listed(owner, "?page=2")

    assert _kinds(first) == [_time(n) for n in range(10)]
    assert _kinds(second) == [_time(10)]
    assert (second["listed"], second["total"]) == (0, 11)
    assert "gone-" not in repr((first, second))


# Stopping and letting back


async def test_停掉与恢复写作__停掉与恢复(
    owner: httpx.AsyncClient, writer: httpx.AsyncClient, db_session: AsyncSession
) -> None:
    await seed_writer(db_session)
    profile_id = await _profile_id(db_session, WRITER)

    stopped = await _stop(owner, profile_id)

    assert (stopped.status_code, stopped.json()) == (200, {"stoppedAt": _STOPPED_AT})
    assert (await _stop(owner, profile_id)).json() == {"stoppedAt": _STOPPED_AT}
    _refused(await writer.get(f"{_ADMIN}/posts"), 403, "writing_stopped")
    assert (await _listed(owner))["items"][0]["stoppedAt"] == _STOPPED_AT

    assert (await _resume(owner)).status_code == 204

    assert (await writer.get(f"{_ADMIN}/posts")).status_code == 200
    assert (await _listed(owner))["items"][0]["stoppedAt"] is None
    _refused(await _resume(owner), 404, "not_found")


async def test_停掉与恢复写作__停写后退出的人(
    owner: httpx.AsyncClient, writer: httpx.AsyncClient, db_session: AsyncSession
) -> None:
    await seed_writer(db_session)
    profile_id = await _profile_id(db_session, WRITER)
    await _stop(owner, profile_id)
    assert (await writer.post(_LEAVE, json=_DELETE_ALL)).status_code == 204

    listed = await owner.get(_WRITERS)

    assert listed.json()["items"] == [_departed(_STOPPED_AT)]
    assert (listed.json()["listed"], listed.json()["total"]) == (0, 1)
    assert WRITER not in listed.text
    assert "林一" not in listed.text
    form = {**_FORM, "name": "回来的人", "handle": "again"}
    _refused(await writer.post(_START, json=form), 403, "writing_stopped")
    assert (await _resume(owner)).status_code == 204
    assert (await _listed(owner))["items"] == []
    assert WRITER not in repr(await stored_rows(db_session))
    started = await writer.post(_START, json=form)
    assert started.status_code == 201, started.text
    assert (await _listed(owner))["listed"] == 1


async def test_停掉与恢复写作__停写后注销(
    owner: httpx.AsyncClient, writer: httpx.AsyncClient, db_session: AsyncSession
) -> None:
    await seed_writer(db_session)
    await _stop(owner, await _profile_id(db_session, WRITER))
    assert (await _notify_deleted(writer)).status_code == 204

    body = await _listed(owner)

    assert (body["items"], body["total"]) == ([], 0)


@pytest.mark.parametrize("who", ["站长自己", "已退出的"])
async def test_停掉与恢复写作__停掉不在名单里的(
    owner: httpx.AsyncClient, writer: httpx.AsyncClient, db_session: AsyncSession, who: str
) -> None:
    await seed_writer(db_session)
    if who == "站长自己":
        await make_profile(db_session, "curry", "站长", user_id=None)
        profile_id = await _profile_id(db_session, None)
    else:
        profile_id = await _profile_id(db_session, WRITER)
        assert (await writer.post(_LEAVE, json=_DELETE_ALL)).status_code == 204

    refused = await _stop(owner, profile_id)

    _refused(refused, 404, "not_found")
    assert (await stored_rows(db_session))["writing_stops"] == []


# At the same time as leaving and the deletion notice


@pytest.mark.parametrize("stop_first", [True, False], ids=["停写在前", "退出在前"])
async def test_停掉与恢复写作__同时停与退出(
    owner: httpx.AsyncClient,
    writer: httpx.AsyncClient,
    db_session: AsyncSession,
    stop_first: bool,
) -> None:
    await seed_writer(db_session)
    stop = _stop(owner, await _profile_id(db_session, WRITER))
    leave = writer.post(_LEAVE, json=_DELETE_ALL)

    answers = await overlapped(
        db_session,
        *((stop, leave) if stop_first else (leave, stop)),
        table="writing_stops" if stop_first else "authors",
    )

    stopped, left = answers if stop_first else reversed(answers)
    assert left.status_code == 204, left.text
    rows = await stored_rows(db_session)
    if stop_first:
        assert stopped.status_code == 200, stopped.text
        assert [row["user_id"] for row in rows.pop("writing_stops")] == [WRITER]
    else:
        _refused(stopped, 404, "not_found")
        assert rows.pop("writing_stops") == []
    assert WRITER not in repr(rows)


async def test_停掉与恢复写作__停写与注销同时到达(
    owner: httpx.AsyncClient, writer: httpx.AsyncClient, db_session: AsyncSession
) -> None:
    await seed_writer(db_session)
    profile_id = await _profile_id(db_session, WRITER)

    notified, stopped = await overlapped(
        db_session,
        _notify_deleted(writer),
        _stop(owner, profile_id),
        table="deleted_accounts",
    )

    assert notified.status_code == 204, notified.text
    _refused(stopped, 404, "not_found")
    assert (await stored_rows(db_session))["writing_stops"] == []


# Waiting for locks


@pytest.mark.parametrize("action", ["stop", "resume"])
async def test_停掉与恢复写作__忙(
    owner: httpx.AsyncClient,
    db_session: AsyncSession,
    monkeypatch: pytest.MonkeyPatch,
    caplog: pytest.LogCaptureFixture,
    action: str,
) -> None:
    monkeypatch.setattr(review_service, "LOCK_SECONDS", 0.3)
    profile_id = await _writer(db_session)
    if action == "resume":
        await _stop(owner, profile_id)
    before = await stored_rows(db_session)
    caplog.clear()
    caplog.set_level(logging.DEBUG)
    # what leaving and the deletion notice take first
    await lock_account(db_session, WRITER)

    try:
        async with asyncio.timeout(3):
            refused = await (_stop(owner, profile_id) if action == "stop" else _resume(owner))
    finally:
        await db_session.rollback()

    _refused(refused, 429, "writer_leaving")
    assert (refused.json()["retryAfterSeconds"], refused.headers["retry-after"]) == (5, "5")
    assert _logged(caplog) == []
    assert await stored_rows(db_session) == before


# Logs


async def test_后台操作的日志__停写与恢复(
    owner: httpx.AsyncClient, db_session: AsyncSession, caplog: pytest.LogCaptureFixture
) -> None:
    profile_id = await _writer(db_session)
    caplog.set_level(logging.DEBUG)

    await _stop(owner, profile_id)
    await _resume(owner)

    assert _logged(caplog) == [
        (logging.INFO, f"site_admin action=stop_writing id={profile_id}"),
        (logging.INFO, f"site_admin action=resume_writing id={profile_id}"),
    ]
    assert WRITER not in caplog.text
    assert _STOPPED_AT not in "".join(line for _, line in _logged(caplog))


async def test_后台操作的日志__恢复已退出的人(
    owner: httpx.AsyncClient,
    writer: httpx.AsyncClient,
    db_session: AsyncSession,
    caplog: pytest.LogCaptureFixture,
) -> None:
    await seed_writer(db_session)
    await _stop(owner, await _profile_id(db_session, WRITER))
    await writer.post(_LEAVE, json=_DELETE_ALL)
    caplog.clear()
    caplog.set_level(logging.DEBUG)

    assert (await _resume(owner)).status_code == 204

    assert _logged(caplog) == [(logging.INFO, "site_admin action=resume_writing")]


async def test_后台操作的日志__停写与恢复失败不记(
    owner: httpx.AsyncClient,
    writer: httpx.AsyncClient,
    db_session: AsyncSession,
    caplog: pytest.LogCaptureFixture,
) -> None:
    profile_id = await _writer(db_session)
    caplog.set_level(logging.DEBUG)

    refused = [
        await _stop(owner, str(uuid.uuid4())),
        await _resume(owner),
        await _stop(writer, profile_id),
        await owner.post(_STOP, json={}),
    ]

    assert [r.status_code for r in refused] == [404, 404, 404, 400]
    assert _logged(caplog) == []
    assert (await stored_rows(db_session))["writing_stops"] == []

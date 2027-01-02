"""Starting to write, leaving, the deletion notice and a stop of one account, at the same time: one
after another, whatever the order, and no account id stays that nothing can remove
(add-open-writing D8). Each race is forced, against real PostgreSQL."""

from __future__ import annotations

import asyncio
from collections.abc import AsyncIterator, Awaitable, Callable
from datetime import UTC, datetime
from itertools import permutations
from typing import Any

import httpx
import pytest
from fastapi import FastAPI
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from app.content.authors import service as authors
from app.content.authors.schemas import OwnProfile
from app.core.readers import lock_account
from app.core.writers import GUIDELINES_VERSION, stop_writing
from tests.integration.admin_client import WRITER, admin_client, build_app
from tests.integration.author_content import (
    AT,
    image_row,
    seed_writer,
    stored_rows,
    take_deletion_markers,
    working_copy,
)
from tests.integration.overlap import overlapped, overlapped_at_commit
from tests.integration.posts_factory import make_post
from tests.integration.test_author_leave import _DELETE_ALL, _LEAVE, _notify_deleted

_NOW = datetime(2027, 1, 5, 6, 3, 22, tzinfo=UTC)
# not the address of `seed_writer`, which a leaving retires
_FORM = {
    "name": "又一个笔名",
    "handle": "linyi-2",
    "bio": "",
    "guidelinesVersion": GUIDELINES_VERSION,
    "agreed": True,
}

_orders = pytest.mark.parametrize("swapped", [False, True], ids=["登记次序", "次序调换"])


@pytest.fixture
def app(postgres_url: str) -> FastAPI:
    return build_app(postgres_url, open_writing=True)


@pytest.fixture
async def writer(app: FastAPI, postgres_url: str) -> AsyncIterator[httpx.AsyncClient]:
    async with admin_client(postgres_url, app=app, sub=WRITER, mfa=False) as client:
        yield client


async def _start(client: httpx.AsyncClient) -> httpx.Response:
    return await client.post("/api/v1/me/writing", json=_FORM)


async def _leave(client: httpx.AsyncClient) -> httpx.Response:
    return await client.post(_LEAVE, json=_DELETE_ALL)


async def _stop(app: FastAPI) -> datetime | None:
    """In a transaction of its own, as the console will."""
    async with app.state.session_factory() as session:
        stopped_at: datetime | None = await stop_writing(session, WRITER, _NOW)
        await session.commit()
    return stopped_at


async def _seed(session: AsyncSession) -> None:
    """A writer with a public post, a draft and an image."""
    await seed_writer(session)
    await make_post(session, "hello", published_at=AT, body="正文", user_id=WRITER)
    session.add_all([working_copy(WRITER), image_row(WRITER)])
    await session.commit()


async def _assert_only_the_marker(session: AsyncSession) -> None:
    rows = await stored_rows(session)
    assert take_deletion_markers(rows) == [WRITER]
    assert WRITER not in repr(rows)


# -- starting and the deletion notice --


@_orders
async def test_开始写作与注销同时发生__同时到达_开始停在提交前(
    app: FastAPI, writer: httpx.AsyncClient, db_session: AsyncSession, swapped: bool
) -> None:
    if swapped:
        app.state.account_cleanups.reverse()

    # the row in the list is there and nobody sees it: the notice has only the account to wait for
    started, notified = await overlapped_at_commit(
        db_session, _start(writer), _notify_deleted(writer), table="authors"
    )

    assert (started.status_code, notified.status_code) == (201, 204), started.text
    await _assert_only_the_marker(db_session)
    # nor does the process keep how often it started
    assert WRITER not in app.state.start_rate._counters


@_orders
async def test_开始写作与注销同时发生__同时到达_通知在前(
    app: FastAPI, writer: httpx.AsyncClient, db_session: AsyncSession, swapped: bool
) -> None:
    if swapped:
        app.state.account_cleanups.reverse()

    # the notice is held where it takes the account off the list
    notified, started = await overlapped(
        db_session, _notify_deleted(writer), _start(writer), table="authors"
    )

    assert notified.status_code == 204, notified.text
    assert (started.status_code, started.json()["code"]) == (401, "unauthenticated"), started.text
    await _assert_only_the_marker(db_session)
    assert WRITER not in app.state.start_rate._counters


# -- starting and leaving --


async def test_开始_退出_注销与停写互斥__退出停在提交前时又点开始写作(
    writer: httpx.AsyncClient, db_session: AsyncSession
) -> None:
    await _seed(db_session)

    left, started = await overlapped_at_commit(
        db_session, _leave(writer), _start(writer), table="authors"
    )

    # as if it had started after it left, not told of what is being removed
    assert left.status_code == 204, left.text
    assert (started.status_code, started.json()["handle"]) == (201, "linyi-2"), started.text
    rows = await stored_rows(db_session)
    assert [row["user_id"] for row in rows["authors"]] == [WRITER]
    mine = [row["handle"] for row in rows["author_profiles"] if row["user_id"] == WRITER]
    assert mine == ["linyi-2"]
    assert [row["handle"] for row in rows["retired_handles"]] == ["linyi"]
    for name in ("posts", "post_working_copies", "media"):
        assert [row["user_id"] for row in rows[name]] == ["removed"], name


async def test_开始_退出_注销与停写互斥__重复点开始写作读到一半时退出(
    writer: httpx.AsyncClient, db_session: AsyncSession, monkeypatch: pytest.MonkeyPatch
) -> None:
    await _seed(db_session)
    real = authors.get_own_profile
    leaving: list[asyncio.Future[httpx.Response]] = []

    async def leave_meanwhile(session: AsyncSession, owner_id: str | None) -> OwnProfile:
        """Found in the list, and the profile not read yet: leaves until it is done or waits."""
        leaving.append(asyncio.ensure_future(_leave(writer)))
        waiting = text("SELECT count(*) FROM pg_locks WHERE NOT granted")
        for _ in range(1000):  # about ten seconds
            if leaving[0].done() or (await db_session.execute(waiting)).scalar_one():
                break
            await asyncio.sleep(0.01)
        return await real(session, owner_id)

    monkeypatch.setattr(authors, "get_own_profile", leave_meanwhile)
    started = await _start(writer)
    left = await leaving[0]

    assert (started.status_code, started.json().get("handle")) == (200, "linyi"), started.text
    assert left.status_code == 204, left.text
    assert WRITER not in repr(await stored_rows(db_session))


# -- a stop and leaving --


@pytest.mark.parametrize("stop_first", [True, False], ids=["停写在前", "退出在前"])
async def test_开始_退出_注销与停写互斥__停写与退出同时到达(
    app: FastAPI, writer: httpx.AsyncClient, db_session: AsyncSession, stop_first: bool
) -> None:
    await _seed(db_session)
    stop, leave = _stop(app), _leave(writer)

    answers = await overlapped_at_commit(
        db_session,
        *((stop, leave) if stop_first else (leave, stop)),
        table="writing_stops" if stop_first else "authors",
    )

    stopped, left = answers if stop_first else reversed(answers)
    assert left.status_code == 204, left.text
    assert stopped == (_NOW if stop_first else None)
    rows = await stored_rows(db_session)
    # leaving keeps the stop, and only that
    assert rows.pop("writing_stops") == (
        [{"user_id": WRITER, "stopped_at": _NOW}] if stop_first else []
    )
    assert WRITER not in repr(rows)
    again = await _start(writer)
    if stop_first:
        assert (again.status_code, again.json()["code"]) == (403, "writing_stopped"), again.text
    else:
        assert again.status_code == 201, again.text


# -- a stop and the deletion notice --


@_orders
@pytest.mark.parametrize("stop_first", [True, False], ids=["停写在前", "通知在前"])
async def test_开始_退出_注销与停写互斥__停写与注销通知同时到达(
    app: FastAPI,
    writer: httpx.AsyncClient,
    db_session: AsyncSession,
    stop_first: bool,
    swapped: bool,
) -> None:
    await _seed(db_session)
    if swapped:
        app.state.account_cleanups.reverse()
    stop, notice = _stop(app), _notify_deleted(writer)

    answers = await overlapped(
        db_session,
        *((stop, notice) if stop_first else (notice, stop)),
        table="writing_stops" if stop_first else "authors",
    )

    stopped, notified = answers if stop_first else reversed(answers)
    assert notified.status_code == 204, notified.text
    assert stopped == (_NOW if stop_first else None)
    await _assert_only_the_marker(db_session)


# -- all four --


@_orders
@pytest.mark.parametrize("order", list(permutations(("开始", "退出", "停写", "注销"))), ids="".join)
async def test_开始_退出_注销与停写互斥__四种同时到达(
    app: FastAPI,
    writer: httpx.AsyncClient,
    db_session: AsyncSession,
    order: tuple[str, ...],
    swapped: bool,
) -> None:
    await _seed(db_session)
    if swapped:
        app.state.account_cleanups.reverse()
    send: dict[str, Callable[[], Awaitable[Any]]] = {
        "开始": lambda: _start(writer),
        "退出": lambda: _leave(writer),
        "停写": lambda: _stop(app),
        "注销": lambda: _notify_deleted(writer),
    }

    # every one of them is let in and waits for the account; they go on in this order
    await lock_account(db_session, WRITER)
    answers = await overlapped(db_session, *(send[name]() for name in order))

    expected = _in_turn(order)
    got = [one.status_code if isinstance(one, httpx.Response) else one for one in answers]
    assert dict(zip(order, got, strict=True)) == expected
    await _assert_only_the_marker(db_session)


def _in_turn(order: tuple[str, ...]) -> dict[str, int | datetime | None]:
    """What each is answered when they come one after another, for a writer who has started."""
    answers: dict[str, int | datetime | None] = {}
    listed, stopped, deleted = True, False, False
    for name in order:
        if name == "注销":
            answers[name] = 204
            listed, stopped, deleted = False, False, True
        elif name == "停写":
            answers[name] = _NOW if listed else None
            stopped = listed
        elif deleted:
            answers[name] = 401
        elif name == "退出":
            answers[name] = 204
            listed = False
        else:
            answers[name] = 403 if stopped else 200 if listed else 201
            listed = listed or not stopped
    return answers

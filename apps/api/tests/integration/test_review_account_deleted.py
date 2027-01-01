"""A writer's reviews go with the account, and none can be left behind afterwards."""

from __future__ import annotations

import uuid
from collections.abc import AsyncIterator
from datetime import UTC, datetime, timedelta
from typing import Any

import httpx
import pytest
from fastapi import FastAPI
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from app.core import admin
from app.core.readers import add_deleted_account, is_deleted, purge_deleted_accounts
from tests.auth_keys import sign
from tests.integration.admin_client import (
    AUTHOR,
    KEY,
    WRITER,
    WRITER_B,
    add_writer,
    admin_client,
    build_app,
    same_app_client,
)
from tests.integration.overlap import overlapped
from tests.integration.test_review_submit import (
    _draft,
    _published,
    _refused,
    _returned,
    _rows,
    _send,
)

_POSTS = "/api/v1/admin/posts"
_NOTICES = "/api/v1/internal/account-events"
_SAVED = {"slug": "hello", "title": "后写", "summary": "摘要", "bodyMarkdown": "正文"}


@pytest.fixture(autouse=True)
async def _writers(db_session: AsyncSession) -> None:
    for writer in (WRITER, WRITER_B):
        await add_writer(db_session, writer)


@pytest.fixture
def app(postgres_url: str) -> FastAPI:
    return build_app(postgres_url)


@pytest.fixture
async def writer(app: FastAPI, postgres_url: str) -> AsyncIterator[httpx.AsyncClient]:
    async with admin_client(postgres_url, app=app, sub=WRITER) as client:
        yield client


@pytest.fixture
async def login(writer: httpx.AsyncClient, app: FastAPI) -> AsyncIterator[httpx.AsyncClient]:
    """The login service, calling the app that `writer` keeps running."""
    async with same_app_client(app, sub=None) as client:
        yield client


async def _delete_account(login: httpx.AsyncClient, sub: str = WRITER) -> httpx.Response:
    notice = sign(KEY, "admin", aud="blog-events", type="account.deleted", sub=sub, jti="e1")
    return await login.post(_NOTICES, headers={"Authorization": f"Bearer {notice}"})


async def _submitted(client: httpx.AsyncClient, post_id: uuid.UUID) -> None:
    response = await _send(client, "submit", post_id)
    assert response.status_code == 200, response.text


async def _posts(session: AsyncSession) -> list[Any]:
    """Every working copy and every post as stored now."""
    stored = [
        (await session.execute(text(f"SELECT * FROM {table} ORDER BY id"))).all()  # noqa: S608
        for table in ("post_working_copies", "posts")
    ]
    await session.rollback()
    return stored


async def test_作者注销时删除审核记录__等待审核的和被退回的都删_别的作者的还在(
    writer: httpx.AsyncClient,
    login: httpx.AsyncClient,
    app: FastAPI,
    db_session: AsyncSession,
    caplog: pytest.LogCaptureFixture,
) -> None:
    await _submitted(writer, await _draft(db_session))
    await _returned(db_session, await _draft(db_session, slug="other"))
    kept = await _draft(db_session, user_id=WRITER_B, slug="kept")
    async with same_app_client(app, sub=WRITER_B) as other:
        await _submitted(other, kept)
    assert len(await _rows(db_session)) == 3
    posts = await _posts(db_session)
    caplog.clear()

    for _ in range(2):  # the login service may send a notice again
        assert (await _delete_account(login)).status_code == 204
        assert [row["post_id"] for row in await _rows(db_session)] == [kept]

    assert await _posts(db_session) == posts
    assert [record for record in caplog.records if record.name.startswith("app.")] == []


async def test_作者注销时删除审核记录__已注销标记被清掉以后仍没有记录(
    writer: httpx.AsyncClient, login: httpx.AsyncClient, db_session: AsyncSession
) -> None:
    await _submitted(writer, await _draft(db_session))
    await _returned(db_session, await _draft(db_session, slug="other"))
    assert (await _delete_account(login)).status_code == 204

    assert await purge_deleted_accounts(db_session, datetime.now(UTC) + timedelta(days=2)) == 1
    await db_session.commit()

    assert await is_deleted(db_session, WRITER) is False
    assert await _rows(db_session) == []


@pytest.mark.parametrize("action", ["submit", "withdraw"])
async def test_作者注销时删除审核记录__注销后用旧令牌(
    writer: httpx.AsyncClient, login: httpx.AsyncClient, db_session: AsyncSession, action: str
) -> None:
    post_id = await _draft(db_session)
    await _submitted(writer, post_id)
    assert (await _delete_account(login)).status_code == 204
    posts = await _posts(db_session)

    _refused(await _send(writer, action, post_id), 401, "unauthenticated")

    assert await _rows(db_session) == []
    assert await _posts(db_session) == posts


@pytest.mark.parametrize(
    ("action", "status", "code"),
    [("submit", 401, "unauthenticated"), ("withdraw", 409, "not_under_review")],
)
async def test_作者注销时删除审核记录__放行之后处理之前注销(
    writer: httpx.AsyncClient,
    login: httpx.AsyncClient,
    db_session: AsyncSession,
    monkeypatch: pytest.MonkeyPatch,
    action: str,
    status: int,
    code: str,
) -> None:
    post_id = await _draft(db_session)
    if action == "withdraw":
        await _submitted(writer, post_id)
    posts = await _posts(db_session)
    notices: list[int] = []

    async def deleted_just_after(session: AsyncSession, user_id: str) -> bool:
        answer = await is_deleted(session, user_id)
        notices.append((await _delete_account(login)).status_code)
        return answer

    # the guard's own question alone; the one asked under the account's lock stays as it is
    monkeypatch.setattr(admin, "is_deleted", deleted_just_after)

    response = await _send(writer, action, post_id)

    assert notices == [204]
    _refused(response, status, code)
    assert await _rows(db_session) == []
    assert await _posts(db_session) == posts


@pytest.mark.parametrize("submit_first", [True, False], ids=["提交在前", "注销在前"])
async def test_作者注销时删除审核记录__注销与提交同时到达(
    writer: httpx.AsyncClient,
    login: httpx.AsyncClient,
    db_session: AsyncSession,
    submit_first: bool,
) -> None:
    post_id = await _draft(db_session)
    posts = await _posts(db_session)
    submit, notice = _send(writer, "submit", post_id), _delete_account(login)

    # the first has the account's lock and waits to write a review; the second waits for the lock
    responses = await overlapped(
        db_session,
        *((submit, notice) if submit_first else (notice, submit)),
        table="post_reviews",
    )

    assert [r.status_code for r in responses] == ([200, 204] if submit_first else [204, 401])
    assert await _rows(db_session) == []
    assert await _posts(db_session) == posts


@pytest.fixture
def _notice_waits_once_erased(app: FastAPI) -> None:
    """Lets `overlapped` hold a notice that has erased the reviews and not committed yet: this
    changes no working copy, but asks for the lock that changing one takes."""

    async def touch(session: AsyncSession, _: str) -> None:
        await session.execute(text("UPDATE post_working_copies SET version = version WHERE false"))

    app.state.account_cleanups.append(touch)


async def test_作者注销时删除审核记录__注销与撤回同时到达_撤回在前(
    writer: httpx.AsyncClient, login: httpx.AsyncClient, db_session: AsyncSession
) -> None:
    post_id = await _draft(db_session)
    await _submitted(writer, post_id)

    withdrawn, notice = await overlapped(
        db_session,
        _send(writer, "withdraw", post_id),
        _delete_account(login),
        table="post_reviews",
    )

    assert (withdrawn.status_code, notice.status_code) == (200, 204), withdrawn.text
    assert await _rows(db_session) == []


@pytest.mark.usefixtures("_notice_waits_once_erased")
async def test_作者注销时删除审核记录__注销与撤回同时到达_注销在前(
    writer: httpx.AsyncClient, login: httpx.AsyncClient, db_session: AsyncSession
) -> None:
    post_id = await _draft(db_session)
    await _submitted(writer, post_id)

    notice, withdrawn = await overlapped(
        db_session, _delete_account(login), _send(writer, "withdraw", post_id)
    )

    assert notice.status_code == 204
    _refused(withdrawn, 409, "not_under_review")
    assert await _rows(db_session) == []


@pytest.mark.usefixtures("_notice_waits_once_erased")
@pytest.mark.parametrize("save_first", [True, False], ids=["保存在前", "注销在前"])
async def test_作者注销时删除审核记录__注销与保存同时到达(
    writer: httpx.AsyncClient,
    login: httpx.AsyncClient,
    db_session: AsyncSession,
    save_first: bool,
) -> None:
    post_id = await _draft(db_session)
    await _returned(db_session, post_id)
    save = writer.put(f"{_POSTS}/{post_id}", json={"version": 3, **_SAVED})
    notice = _delete_account(login)

    responses = await overlapped(db_session, *((save, notice) if save_first else (notice, save)))

    saved, noticed = responses if save_first else reversed(responses)
    assert (saved.status_code, noticed.status_code) == (200, 204), saved.text
    assert (saved.json()["title"], saved.json()["version"]) == ("后写", 4)
    # the answer shows the review as the save found it, not one that was already erased
    assert (saved.json()["review"] is not None) is save_first
    assert await _rows(db_session) == []


@pytest.mark.usefixtures("_notice_waits_once_erased")
@pytest.mark.parametrize("action", ["discard", "unpublish"])
@pytest.mark.parametrize("change_first", [True, False], ids=["改动在前", "注销在前"])
async def test_作者注销时删除审核记录__注销与放弃修改或下线同时到达(
    writer: httpx.AsyncClient,
    login: httpx.AsyncClient,
    db_session: AsyncSession,
    action: str,
    change_first: bool,
) -> None:
    post_id = await _published(db_session, title="改过")
    await _returned(db_session, post_id)
    change, notice = _send(writer, action, post_id), _delete_account(login)

    responses = await overlapped(
        db_session, *((change, notice) if change_first else (notice, change))
    )

    assert [r.status_code for r in responses] == ([200, 204] if change_first else [204, 200])
    assert await _rows(db_session) == []


@pytest.mark.usefixtures("_notice_waits_once_erased")
@pytest.mark.parametrize("delete_first", [True, False], ids=["删除在前", "注销在前"])
async def test_作者注销时删除审核记录__注销与删除草稿同时到达(
    writer: httpx.AsyncClient,
    login: httpx.AsyncClient,
    db_session: AsyncSession,
    delete_first: bool,
) -> None:
    post_id = await _draft(db_session)
    await _returned(db_session, post_id)
    delete, notice = _send(writer, "delete", post_id), _delete_account(login)

    responses = await overlapped(
        db_session, *((delete, notice) if delete_first else (notice, delete))
    )

    assert [r.status_code for r in responses] == [204, 204]
    assert await _rows(db_session) == []


async def test_作者注销时删除审核记录__站长的提交不看已注销标记(
    writer: httpx.AsyncClient, app: FastAPI, db_session: AsyncSession
) -> None:
    await add_deleted_account(db_session, AUTHOR)
    post_id = await _draft(db_session, user_id=None)

    async with same_app_client(app, sub=AUTHOR) as owner:
        _refused(await _send(owner, "submit", post_id), 409, "owner_publishes")

"""The site owner lists every post that has been public, takes any of them offline and restores an
anonymous one (blog-admin)."""

from __future__ import annotations

import logging
import uuid
from collections.abc import AsyncIterator
from datetime import timedelta
from typing import Any

import httpx
import pytest
from fastapi import FastAPI
from sqlalchemy import delete, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.content.models import Post, PostWorkingCopy
from app.content.review import service as review_service
from app.core.writers import KEPT_OWNER, REMOVED_OWNER, AuthorAccount, stop_writing
from tests.auth_keys import jwks, sign
from tests.integration.admin_client import (
    AUTHOR,
    JWK,
    KEY,
    WRITER,
    WRITER_B,
    build_app,
    same_app_client,
    seen_of,
    token,
)
from tests.integration.author_content import stored_rows
from tests.integration.overlap import overlapped
from tests.integration.posts_factory import make_post, make_profile
from tests.integration.test_credential_privacy import _restore_log_level
from tests.integration.test_media_serving import _upload
from tests.integration.test_review_read import _submit, _wire
from tests.integration.test_review_submit import (
    _NOW,
    _T0,
    _draft,
    _field_errors,
    _published,
    _refused,
    _returned,
    _rows,
    _send,
    _writers,
    app,
    owner,
    writer,
)
from tests.service_logs import served

__all__ = ["_restore_log_level", "_writers", "app", "owner", "writer"]  # fixtures

_SITE = "/api/v1/admin/site"
_ALL = f"{_SITE}/posts"
_POSTS = "/api/v1/admin/posts"
_REVIEWS = "/api/v1/admin/reviews"
_PUBLIC = "/api/v1/posts"
_HELLO = f"{_PUBLIC}/hello"
_ADDRESS = "https://blog.curryxu.com/posts/hello/"
_REASON = "含他人电话"
_SAME = {"slug": "hello", "title": "标题", "summary": "摘要", "bodyMarkdown": "正文"}
_LOGGER = "app.content.site_admin.service"


@pytest.fixture
async def reader(writer: httpx.AsyncClient, app: FastAPI) -> AsyncIterator[httpx.AsyncClient]:
    async with same_app_client(app, sub=None) as client:
        yield client


async def _take_down(
    client: httpx.AsyncClient, post_id: uuid.UUID, reason: str | None = _REASON
) -> httpx.Response:
    body = {} if reason is None else {"reason": reason}
    return await client.post(f"{_ALL}/{post_id}/unpublish", json=body)


async def _restore(client: httpx.AsyncClient, post_id: uuid.UUID) -> httpx.Response:
    return await client.post(f"{_ALL}/{post_id}/restore")


async def _leave(client: httpx.AsyncClient, *, keep: bool) -> httpx.Response:
    return await client.post(
        "/api/v1/admin/my-data/leave", json={"keepPublished": keep, "confirm": True}
    )


async def _listed(client: httpx.AsyncClient, query: str = "") -> dict[str, Any]:
    response = await client.get(_ALL + query)
    assert response.status_code == 200, response.text
    body: dict[str, Any] = response.json()
    return body


async def _post(session: AsyncSession, post_id: uuid.UUID) -> dict[str, Any]:
    """The posts row as stored now, every column."""
    statement = select(*Post.__table__.columns).where(Post.id == post_id)
    row = dict((await session.execute(statement)).mappings().one())
    await session.rollback()
    return row


async def _of(
    session: AsyncSession,
    user_id: str | None,
    slug: str = "hello",
    *,
    status: str = "published",
) -> uuid.UUID:
    """A post of `user_id` with its working copy."""
    post = await make_post(session, slug, status=status, published_at=_T0, user_id=user_id)
    return await _draft(session, id=post.id, user_id=user_id, slug=slug, title=slug)


async def _gone(reader: httpx.AsyncClient) -> None:
    response = await reader.get(_HELLO)
    assert response.status_code == 404, response.text


# The list


async def test_下线任何一篇文章__列表里没有草稿(
    writer: httpx.AsyncClient, owner: httpx.AsyncClient, db_session: AsyncSession
) -> None:
    await make_profile(db_session, "jia", "甲", user_id=WRITER)
    await make_profile(db_session, "curry", "站长", user_id=None)
    await _draft(db_session, slug="draft", title="草稿")
    edited = await _published(db_session, title="没提交的标题", slug="unsent")
    mine = await make_post(
        db_session,
        "mine",
        published_at=_T0 + timedelta(days=2),
        user_id=None,
        title="站长的",
    )
    kept = await make_post(
        db_session,
        "kept",
        status="unpublished",
        published_at=_T0 + timedelta(days=1),
        user_id=KEPT_OWNER,
        title="匿名的",
    )
    await make_post(db_session, "gone", published_at=_T0, user_id=REMOVED_OWNER)
    await make_post(db_session, "never", status="draft", published_at=None, user_id=WRITER)

    response = await owner.get(_ALL)

    assert response.status_code == 200, response.text
    assert response.headers["cache-control"] == "private, no-store"
    assert response.json() == {
        "items": [
            {
                "id": str(mine.id),
                "title": "站长的",
                "penName": "站长",
                "author": "owner",
                "status": "published",
                "publishedAt": "2026-01-03T00:00:00Z",
                "publicUrl": "https://blog.curryxu.com/posts/mine/",
            },
            {
                "id": str(kept.id),
                "title": "匿名的",
                "penName": None,
                "author": "anonymous",
                "status": "unpublished",
                "publishedAt": "2026-01-02T00:00:00Z",
                "publicUrl": None,
            },
            {
                "id": str(edited),
                "title": "标题",
                "penName": "甲",
                "author": "writer",
                "status": "published",
                "publishedAt": "2026-01-01T00:00:00Z",
                "publicUrl": _ADDRESS,
            },
        ],
        "page": 1,
        "pageSize": 10,
        "total": 3,
    }
    assert WRITER not in response.text


async def test_下线任何一篇文章__列表分页(
    owner: httpx.AsyncClient, db_session: AsyncSession
) -> None:
    for number in range(3):
        await make_post(
            db_session, f"p{number}", published_at=_T0 + timedelta(days=number), user_id=WRITER_B
        )

    second = await _listed(owner, "?page=2&page_size=2")
    past = await _listed(owner, f"?page={10**30}")

    assert [item["title"] for item in second["items"]] == ["p0"]
    assert (second["page"], second["pageSize"], second["total"]) == (2, 2, 3)
    assert (past["items"], past["total"]) == ([], 3)


async def test_从写作页进后台__概况给出待审核的数目(
    writer: httpx.AsyncClient, owner: httpx.AsyncClient, db_session: AsyncSession
) -> None:
    before = await owner.get(_SITE)
    await _submit(writer, db_session, await _draft(db_session))
    await _returned(db_session, await _draft(db_session, slug="back"))

    after = await owner.get(_SITE)

    assert (before.status_code, before.json()) == (200, {"pendingPosts": 0, "pendingProfiles": 0})
    waiting = (await owner.get(_REVIEWS)).json()["total"]
    assert after.json() == {"pendingPosts": waiting, "pendingProfiles": 0}
    assert waiting == 1


# Taking down


async def test_下线任何一篇文章__下线别人的(
    writer: httpx.AsyncClient,
    owner: httpx.AsyncClient,
    reader: httpx.AsyncClient,
    db_session: AsyncSession,
) -> None:
    await make_profile(db_session, "jia", "甲", user_id=WRITER)
    _, name = await _upload(writer)
    body = f"正文 ![树](/media/{name})"
    post_id = await _published(db_session, body=body, body_markdown=body, title="改过")
    waiting = await _submit(writer, db_session, post_id)
    (review,) = await _rows(db_session)
    before = await _post(db_session, post_id)
    assert (await reader.get(f"/api/v1/media/{name}")).status_code == 200

    response = await _take_down(owner, post_id, f" {_REASON} \n")

    assert response.status_code == 204, response.text
    await _gone(reader)
    assert (await reader.get(f"/api/v1/media/{name}")).status_code == 404
    assert (await owner.get(_REVIEWS)).json()["total"] == 0
    assert (await owner.get(f"{_REVIEWS}/{waiting}")).status_code == 404
    assert await _post(db_session, post_id) == before | {"status": "unpublished"}
    (returned,) = await _rows(db_session)
    assert returned["submission_id"] != review["submission_id"]
    assert returned == review | {
        "submission_id": returned["submission_id"],
        "state": "returned",
        "reason": _REASON,
        "version": 4,
    }
    seen = (await writer.get(f"{_POSTS}/{post_id}")).json()
    assert (seen["status"], seen["version"]) == ("unpublished", 4)
    assert (seen["review"]["state"], seen["review"]["reason"]) == ("returned", _REASON)

    # not public again but through the owner
    _refused(await _send(writer, "publish", post_id, 4), 403, "review_required")
    await _submit_again(writer, post_id, 4)
    await _gone(reader)
    (row,) = await _rows(db_session)
    approved = await owner.post(
        f"{_REVIEWS}/{row['submission_id']}/approve", json={"profileSeen": seen_of("jia", "甲")}
    )
    assert approved.status_code == 200, approved.text
    assert (await reader.get(_HELLO)).json()["title"] == "改过"
    assert (await _post(db_session, post_id))["published_at"] == before["published_at"]


async def _submit_again(writer: httpx.AsyncClient, post_id: uuid.UUID, version: int) -> None:
    response = await _send(writer, "submit", post_id, version)
    assert response.status_code == 200, response.text


async def test_下线任何一篇文章__从没提交过的记下线时间(
    owner: httpx.AsyncClient, db_session: AsyncSession
) -> None:
    post_id = await _published(db_session)

    assert (await _take_down(owner, post_id)).status_code == 204

    (review,) = await _rows(db_session)
    assert (review["user_id"], review["state"], review["reason"]) == (WRITER, "returned", _REASON)
    assert (review["submitted_at"], review["version"]) == (_NOW, 4)


@pytest.mark.parametrize("who", [None, KEPT_OWNER], ids=["站长的", "匿名的"])
async def test_下线任何一篇文章__下线自己的与已下线的(
    owner: httpx.AsyncClient,
    reader: httpx.AsyncClient,
    db_session: AsyncSession,
    who: str | None,
) -> None:
    post_id = await _of(db_session, who)
    before = await _post(db_session, post_id)

    first = await _take_down(owner, post_id, None)

    assert first.status_code == 204, first.text
    await _gone(reader)
    assert await _post(db_session, post_id) == before | {"status": "unpublished"}
    assert await _rows(db_session) == []
    for reason in (None, _REASON):  # a reason for either is not looked at
        _refused(await _take_down(owner, post_id, reason), 409, "not_published")
    assert await _rows(db_session) == []


async def test_下线任何一篇文章__别人已下线的(
    owner: httpx.AsyncClient, db_session: AsyncSession
) -> None:
    post_id = await _published(db_session, status="unpublished")
    stored = await stored_rows(db_session)

    _refused(await _take_down(owner, post_id), 409, "not_published")

    assert await stored_rows(db_session) == stored


@pytest.mark.parametrize(
    ("reason", "code"),
    [
        (None, "required"),
        (" \n ", "required"),
        ("字" * 501, "too_long"),
        ("a\0b", "invalid_format"),
    ],
    ids=["缺", "空白", "过长", "含 NUL"],
)
async def test_下线任何一篇文章__下线别人的要写原因(
    owner: httpx.AsyncClient, db_session: AsyncSession, reason: str | None, code: str
) -> None:
    post_id = await _published(db_session)
    stored = await stored_rows(db_session)

    response = await _take_down(owner, post_id, reason)

    assert _field_errors(response) == [("reason", code)]
    assert await stored_rows(db_session) == stored


async def test_下线任何一篇文章__原因最多500字(
    owner: httpx.AsyncClient, db_session: AsyncSession
) -> None:
    post_id = await _published(db_session)

    assert (await _take_down(owner, post_id, "字" * 500)).status_code == 204


@pytest.mark.parametrize("what", ["没有这篇", "草稿", "只有草稿状态的行", "作者已删除"])
async def test_下线任何一篇文章__不存在与已删除的是404(
    owner: httpx.AsyncClient, db_session: AsyncSession, what: str
) -> None:
    post_id = uuid.uuid4()
    if what == "草稿":
        post_id = await _draft(db_session)
    elif what == "只有草稿状态的行":
        post = await make_post(
            db_session, "never", status="draft", published_at=None, user_id=WRITER
        )
        post_id = await _draft(db_session, id=post.id)
    elif what == "作者已删除":
        post_id = await _of(db_session, REMOVED_OWNER, status="unpublished")
    stored = await stored_rows(db_session)

    _refused(await _take_down(owner, post_id), 404, "not_found")
    _refused(await _restore(owner, post_id), 404, "not_found")

    assert await stored_rows(db_session) == stored


async def test_下线任何一篇文章__手工从名单删掉的作者(
    owner: httpx.AsyncClient, reader: httpx.AsyncClient, db_session: AsyncSession
) -> None:
    post_id = await _published(db_session)
    await db_session.execute(delete(AuthorAccount).where(AuthorAccount.user_id == WRITER))
    await db_session.commit()

    response = await _take_down(owner, post_id)

    assert response.status_code == 204, response.text
    await _gone(reader)


@pytest.mark.parametrize("route", ["直接发布", "提交再撤回", "放弃修改", "保留匿名退出"])
async def test_下线任何一篇文章__作者没有别的办法重新公开(
    writer: httpx.AsyncClient,
    owner: httpx.AsyncClient,
    reader: httpx.AsyncClient,
    db_session: AsyncSession,
    route: str,
) -> None:
    post_id = await _published(db_session, title="改过")
    assert (await _take_down(owner, post_id)).status_code == 204

    if route == "直接发布":
        _refused(await _send(writer, "publish", post_id, 4), 403, "review_required")
    elif route == "提交再撤回":
        await _submit_again(writer, post_id, 4)
        assert (await _send(writer, "withdraw", post_id, 4)).status_code == 200
    elif route == "放弃修改":
        assert (await _send(writer, "discard", post_id, 4)).status_code == 200
    else:
        assert (await _leave(writer, keep=True)).status_code == 204

    await _gone(reader)
    assert (await _post(db_session, post_id))["status"] == "unpublished"


async def test_总后台读等待审核的内容__不在名单里的作者的提交哪里都不算(
    writer: httpx.AsyncClient, owner: httpx.AsyncClient, db_session: AsyncSession
) -> None:
    await _submit(writer, db_session, await _draft(db_session))
    query = sign(KEY, "admin", sub=AUTHOR, aud="blog-owner", type="owner.query", amr=...)

    async def seen() -> tuple[int, int, int, int, int]:
        """The number on the admin pages, then the console's and the review list's."""
        overview = (await owner.get(_SITE)).json()
        told = await owner.get(
            "/api/v1/internal/owner/todo", headers={"Authorization": f"Bearer {query}"}
        )
        assert told.status_code == 200, told.text
        reviews = (await owner.get(_REVIEWS)).json()
        return (
            overview["pendingPosts"],
            told.json()["postsTotal"],
            len(told.json()["posts"]),
            reviews["total"],
            len(reviews["items"]),
        )

    assert await seen() == (1, 1, 1, 1, 1)
    await db_session.execute(delete(AuthorAccount).where(AuthorAccount.user_id == WRITER))
    await db_session.commit()

    assert await seen() == (0, 0, 0, 0, 0)


# Restoring


async def test_恢复匿名文章__恢复(
    writer: httpx.AsyncClient,
    owner: httpx.AsyncClient,
    reader: httpx.AsyncClient,
    db_session: AsyncSession,
) -> None:
    post_id = await _published(db_session)
    assert (await _leave(writer, keep=True)).status_code == 204
    before = await _post(db_session, post_id)
    shown = (await reader.get(_HELLO)).json()
    assert (await _take_down(owner, post_id, None)).status_code == 204
    await _gone(reader)

    response = await _restore(owner, post_id)

    assert response.status_code == 204, response.text
    assert await _post(db_session, post_id) == before
    assert (await reader.get(_HELLO)).json() == shown
    _refused(await _restore(owner, post_id), 409, "not_restorable")


@pytest.mark.parametrize("status", ["published", "unpublished"])
@pytest.mark.parametrize("who", [None, WRITER], ids=["站长的", "甲的"])
async def test_恢复匿名文章__别人的文章(
    owner: httpx.AsyncClient,
    reader: httpx.AsyncClient,
    db_session: AsyncSession,
    who: str | None,
    status: str,
) -> None:
    post_id = await _of(db_session, who, status=status)
    stored = await stored_rows(db_session)

    response = await _restore(owner, post_id)

    _refused(response, 409, "not_restorable")
    assert response.json()["message"] == "提交的内容不符合要求"
    assert await stored_rows(db_session) == stored
    assert (await reader.get(_HELLO)).status_code == (200 if status == "published" else 404)


# At the same time as the writer, or as the owner's other window. Whoever comes first, the post is
# not public afterwards.


@pytest.mark.parametrize("first", ["下线", "保存"])
async def test_下线任何一篇文章__作者同时保存(
    writer: httpx.AsyncClient,
    owner: httpx.AsyncClient,
    reader: httpx.AsyncClient,
    db_session: AsyncSession,
    first: str,
) -> None:
    post_id = await _published(db_session)
    down = _take_down(owner, post_id)
    save = writer.put(f"{_POSTS}/{post_id}", json={**_SAME, "version": 3, "title": "后写"})

    if first == "下线":
        taken, saved = await overlapped(db_session, down, save)
        _refused(saved, 409, "version_conflict")
    else:
        saved, taken = await overlapped(db_session, save, down)
        assert saved.status_code == 200, saved.text

    assert taken.status_code == 204, taken.text
    await _gone(reader)
    assert (await _rows(db_session))[0]["state"] == "returned"


@pytest.mark.parametrize("first", ["下线", "提交"])
async def test_下线任何一篇文章__作者同时提交(
    writer: httpx.AsyncClient,
    owner: httpx.AsyncClient,
    reader: httpx.AsyncClient,
    db_session: AsyncSession,
    first: str,
) -> None:
    post_id = await _published(db_session, title="改过")
    down = _take_down(owner, post_id)
    submit = _send(writer, "submit", post_id)

    if first == "下线":
        taken, submitted = await overlapped(db_session, down, submit, table="post_reviews")
        _refused(submitted, 409, "version_conflict")
    else:
        submitted, taken = await overlapped(db_session, submit, down, table="post_reviews")
        assert submitted.status_code == 200, submitted.text

    assert taken.status_code == 204, taken.text
    await _gone(reader)
    (review,) = await _rows(db_session)
    assert (review["state"], review["reason"]) == ("returned", _REASON)
    assert (await owner.get(_REVIEWS)).json()["total"] == 0


@pytest.mark.parametrize("first", ["下线", "通过"])
async def test_下线任何一篇文章__站长在另一个窗口同时通过(
    writer: httpx.AsyncClient,
    owner: httpx.AsyncClient,
    reader: httpx.AsyncClient,
    db_session: AsyncSession,
    first: str,
) -> None:
    await make_profile(db_session, "jia", "甲", user_id=WRITER)
    post_id = await _published(db_session, title="改过")
    submission = await _submit(writer, db_session, post_id)
    down = _take_down(owner, post_id)
    approve = owner.post(
        f"{_REVIEWS}/{submission}/approve", json={"profileSeen": seen_of("jia", "甲")}
    )

    if first == "下线":
        taken, approved = await overlapped(db_session, down, approve)
        _refused(approved, 409, "review_gone")
    else:
        approved, taken = await overlapped(db_session, approve, down)
        assert approved.status_code == 200, approved.text

    assert taken.status_code == 204, taken.text
    await _gone(reader)
    assert (await _post(db_session, post_id))["status"] == "unpublished"
    # whichever came first, the writer is told why
    (row,) = await _rows(db_session)
    assert (row["state"], row["reason"]) == ("returned", _REASON)


@pytest.mark.parametrize("first", ["下线", "退出"])
@pytest.mark.parametrize("keep", [False, True], ids=["删除", "保留匿名"])
async def test_下线任何一篇文章__下线时作者正好保留匿名退出(
    writer: httpx.AsyncClient,
    owner: httpx.AsyncClient,
    reader: httpx.AsyncClient,
    db_session: AsyncSession,
    keep: bool,
    first: str,
) -> None:
    post_id = await _published(db_session)
    down = _take_down(owner, post_id)
    leave = _leave(writer, keep=keep)

    if first == "下线":
        taken, left = await overlapped(db_session, down, leave)
        assert taken.status_code == 204, taken.text
    else:
        left, taken = await overlapped(db_session, leave, down)
        if keep:  # anonymous by then, and still not to stay public
            assert taken.status_code == 204, taken.text
        else:
            _refused(taken, 404, "not_found")

    assert left.status_code == 204, left.text
    await _gone(reader)
    assert (await _post(db_session, post_id))["status"] == "unpublished"
    assert await _rows(db_session) == []


async def test_恢复匿名文章__两个恢复同时到(
    owner: httpx.AsyncClient,
    reader: httpx.AsyncClient,
    db_session: AsyncSession,
    caplog: pytest.LogCaptureFixture,
) -> None:
    post_id = await _of(db_session, KEPT_OWNER, status="unpublished")
    caplog.set_level(logging.DEBUG)

    first, second = await overlapped(
        db_session, _restore(owner, post_id), _restore(owner, post_id), table="posts"
    )

    assert first.status_code == 204, first.text
    _refused(second, 409, "not_restorable")
    assert (await reader.get(_HELLO)).status_code == 200
    assert _logged(caplog) == [(logging.INFO, f"site_admin action=restore id={post_id}")]


async def test_下线任何一篇文章__被停写的人的文章(
    owner: httpx.AsyncClient, reader: httpx.AsyncClient, db_session: AsyncSession
) -> None:
    post_id = await _published(db_session)
    async with db_session.begin():
        assert await stop_writing(db_session, WRITER, _NOW)

    assert (await _take_down(owner, post_id)).status_code == 204

    await _gone(reader)


# Waiting for locks


@pytest.mark.parametrize("held", ["writer_leaving", "review_busy"])
async def test_下线任何一篇文章__不久等锁(
    owner: httpx.AsyncClient,
    db_session: AsyncSession,
    monkeypatch: pytest.MonkeyPatch,
    caplog: pytest.LogCaptureFixture,
    held: str,
) -> None:
    monkeypatch.setattr(review_service, "LOCK_SECONDS", 0.3)
    caplog.set_level(logging.DEBUG)
    post_id = await _published(db_session)
    stored = await stored_rows(db_session)
    query = (
        select(AuthorAccount.user_id).where(AuthorAccount.user_id == WRITER)
        if held == "writer_leaving"
        else select(PostWorkingCopy.user_id).where(PostWorkingCopy.id == post_id)
    )
    await db_session.execute(query.with_for_update())

    try:
        refused = await _take_down(owner, post_id)
    finally:
        await db_session.rollback()

    _refused(refused, 429, held)
    assert _logged(caplog) == []
    assert (refused.json()["retryAfterSeconds"], refused.headers["retry-after"]) == (5, "5")
    assert await stored_rows(db_session) == stored
    assert (await _take_down(owner, post_id)).status_code == 204


async def test_恢复匿名文章__不久等锁(
    owner: httpx.AsyncClient, db_session: AsyncSession, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(review_service, "LOCK_SECONDS", 0.3)
    post_id = await _of(db_session, KEPT_OWNER, status="unpublished")
    query = select(PostWorkingCopy.id).where(PostWorkingCopy.id == post_id)
    await db_session.execute(query.with_for_update())

    try:
        refused = await _restore(owner, post_id)
    finally:
        await db_session.rollback()

    _refused(refused, 429, "review_busy")
    assert (await _restore(owner, post_id)).status_code == 204


# Logs, and who may ask


def _logged(caplog: pytest.LogCaptureFixture) -> list[tuple[int, str]]:
    return [(r.levelno, r.getMessage()) for r in caplog.records if r.name == _LOGGER]


async def test_后台操作的日志__下线与恢复各记一行(
    owner: httpx.AsyncClient, db_session: AsyncSession, caplog: pytest.LogCaptureFixture
) -> None:
    written = await _published(db_session)
    anonymous = await _of(db_session, KEPT_OWNER, "kept")
    caplog.set_level(logging.DEBUG)

    assert (await _take_down(owner, written)).status_code == 204
    assert (await _take_down(owner, anonymous, None)).status_code == 204
    assert (await _restore(owner, anonymous)).status_code == 204

    assert _logged(caplog) == [
        (logging.INFO, f"site_admin action=take_down id={written}"),
        (logging.INFO, f"site_admin action=take_down id={anonymous}"),
        (logging.INFO, f"site_admin action=restore id={anonymous}"),
    ]


async def test_后台操作的日志__失败不记(
    owner: httpx.AsyncClient, db_session: AsyncSession, caplog: pytest.LogCaptureFixture
) -> None:
    post_id = await _published(db_session)
    caplog.set_level(logging.DEBUG)

    refused = [
        await _take_down(owner, post_id, None),
        await _take_down(owner, uuid.uuid4()),
        await _restore(owner, post_id),
        await _restore(owner, uuid.uuid4()),
        await _take_down(owner, await _of(db_session, WRITER, "off", status="unpublished")),
    ]

    assert [r.status_code for r in refused] == [400, 404, 409, 404, 409]
    assert refused[-1].json()["code"] == "not_published"
    assert _logged(caplog) == []


async def test_总后台读等待审核的内容__拿错凭证_查询令牌进不了后台(
    app: FastAPI, writer: httpx.AsyncClient
) -> None:
    """The console's token is no login: it gets what a request with no credential gets."""
    query = sign(KEY, "admin", sub=AUTHOR, aud="blog-owner", type="owner.query", amr=...)
    headers = {"Authorization": f"Bearer {query}"}
    some = uuid.uuid4()

    async with same_app_client(app, sub=None) as console:
        for method, path in (
            ("GET", _SITE),
            ("GET", _ALL),
            ("POST", f"{_ALL}/{some}/unpublish"),
            ("POST", f"{_ALL}/{some}/restore"),
        ):
            asked = await console.request(method, path, headers=headers)
            nothing = await console.request(method, path)
            _refused(asked, 401, "unauthenticated")
            assert _wire(asked) == _wire(nothing), (method, path)


@pytest.mark.usefixtures("_restore_log_level")
async def test_只在需要身份的接口读取登录Cookie__打开后台页面_日志无令牌(
    postgres_url: str, db_session: AsyncSession, capsys: pytest.CaptureFixture[str]
) -> None:
    good = token()
    app = build_app(postgres_url, log_level="DEBUG")
    serve_keys = httpx.MockTransport(lambda _: httpx.Response(200, json=jwks(JWK)))
    # a real server, so that its access log is searched too
    async with served(app) as client, httpx.AsyncClient(transport=serve_keys) as keys:
        # once this is answered the app has started, and has the verifier whose keys are replaced
        assert (await client.get("/healthz")).status_code == 200
        app.state.token_verifier.http = keys
        assert logging.getLogger().level == logging.DEBUG
        # what the site sends when it asks who opens an admin page
        answer = await client.get(_SITE, headers={"Cookie": f"cx_access={good}"})

    assert answer.status_code == 200
    captured = capsys.readouterr()
    logged = captured.out + captured.err
    # the search looks at the real thing: the request is in the access log
    assert _SITE in logged
    for secret in (good, *good.split(".")[1:]):
        assert secret not in logged
        assert secret not in answer.text

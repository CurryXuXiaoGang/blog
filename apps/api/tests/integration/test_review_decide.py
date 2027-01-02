"""The site owner approves or returns a submission: what becomes public is what the owner saw, or
nothing does."""

from __future__ import annotations

import json
import logging
import uuid
from collections.abc import AsyncIterator, Awaitable, Callable
from datetime import UTC, datetime, timedelta
from typing import Any

import httpx
import pytest
from fastapi import FastAPI
from sqlalchemy import delete, select, text, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.content.authors import names
from app.content.authors import repositories as author_repositories
from app.content.authors.models import AuthorProfile
from app.content.models import Post, PostWorkingCopy
from app.content.review import repositories as review_repositories
from app.content.review.models import PostReview
from app.core.readers import is_deleted, purge_deleted_accounts
from tests.image_samples import png
from tests.integration.admin_client import (
    AUTHOR,
    WRITER,
    WRITER_B,
    same_app_client,
    seen_of,
    token,
)
from tests.integration.overlap import overlapped
from tests.integration.posts_factory import make_profile
from tests.integration.test_media_serving import _DATA, _upload
from tests.integration.test_review_account_deleted import _delete_account
from tests.integration.test_review_read import _nothing_left, _submit, _with_image
from tests.integration.test_review_submit import (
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
from tests.service_logs import traces_of

__all__ = ["_writers", "app", "owner", "writer"]  # fixtures

_POSTS = "/api/v1/admin/posts"
_MEDIA = "/api/v1/admin/media"
_REVIEWS = "/api/v1/admin/reviews"
_PUBLIC = "/api/v1/posts"
_HELLO = f"{_PUBLIC}/hello"
_ADDRESS = "https://blog.curryxu.com/posts/hello/"
_REASON = "请注明出处"
_SAME = {"slug": "hello", "title": "标题", "summary": "摘要", "bodyMarkdown": "正文"}


@pytest.fixture
async def reader(writer: httpx.AsyncClient, app: FastAPI) -> AsyncIterator[httpx.AsyncClient]:
    """Somebody who is not signed in, in the app that `writer` keeps running."""
    async with same_app_client(app, sub=None) as client:
        yield client


_SEEN = seen_of("jia", "甲")  # the writer's profile, as `_jia` seeds it


@pytest.fixture(autouse=True)
async def _jia(db_session: AsyncSession) -> None:
    await make_profile(db_session, "jia", "甲", user_id=WRITER)


async def _approve(
    client: httpx.AsyncClient, submission: object, seen: str = _SEEN
) -> httpx.Response:
    return await client.post(f"{_REVIEWS}/{submission}/approve", json={"profileSeen": seen})


async def _return(
    client: httpx.AsyncClient, submission: object, reason: str = _REASON
) -> httpx.Response:
    return await client.post(f"{_REVIEWS}/{submission}/return", json={"reason": reason})


async def _leave(client: httpx.AsyncClient, *, keep: bool) -> httpx.Response:
    return await client.post(
        "/api/v1/admin/my-data/leave", json={"keepPublished": keep, "confirm": True}
    )


async def _decide(client: httpx.AsyncClient, decision: str, submission: object) -> httpx.Response:
    return await (_approve if decision == "approve" else _return)(client, submission)


async def _save(
    client: httpx.AsyncClient, post_id: uuid.UUID, version: int, **edits: object
) -> httpx.Response:
    return await client.put(f"{_POSTS}/{post_id}", json={"version": version, **_SAME, **edits})


async def _own(client: httpx.AsyncClient, post_id: uuid.UUID) -> dict[str, Any]:
    response = await client.get(f"{_POSTS}/{post_id}")
    assert response.status_code == 200, response.text
    body: dict[str, Any] = response.json()
    return body


async def _stored(session: AsyncSession) -> list[Any]:
    """Every post, address, working copy and review as stored now."""
    stored = [
        (await session.execute(text(f"SELECT * FROM {table} ORDER BY 1"))).all()  # noqa: S608
        for table in ("posts", "post_slugs", "post_working_copies", "post_reviews")
    ]
    await session.rollback()
    return stored


async def _shown(reader: httpx.AsyncClient) -> str | None:
    """The title readers see at the address; None: there is nothing."""
    response = await reader.get(_HELLO)
    if response.status_code == 404:
        return None
    assert response.status_code == 200, response.text
    return str(response.json()["title"])


def _approved(response: httpx.Response) -> None:
    assert response.status_code == 200, response.text
    assert response.json() == {"publicUrl": _ADDRESS}


async def test_通过并发布__通过新文章(
    writer: httpx.AsyncClient,
    owner: httpx.AsyncClient,
    reader: httpx.AsyncClient,
    db_session: AsyncSession,
    caplog: pytest.LogCaptureFixture,
) -> None:
    body = " 正文\n"
    post_id = await _draft(
        db_session,
        slug=" hello ",
        title=" 标题 ",
        tags=[" Rust ", "rust"],
        language="en",
        body_markdown=body,
    )
    submission = await _submit(writer, db_session, post_id)
    seen = (await owner.get(f"{_REVIEWS}/{submission}")).json()
    assert (await reader.get(_HELLO)).status_code == 404
    caplog.clear()

    response = await _approve(owner, submission)

    _approved(response)
    assert response.headers["cache-control"] == "private, no-store"
    assert [record for record in caplog.records if record.name.startswith("app.")] == []
    public = (await reader.get(_HELLO)).json()
    for name in ("slug", "title", "summary", "tags", "language", "bodyMarkdown"):
        assert public[name] == seen[name], name
    (own,) = (await writer.get(_POSTS)).json()["items"]
    assert (own["status"], own["review"], own["version"]) == ("published", None, 4)
    assert own["hasUnpublishedChanges"] is False
    assert (await owner.get(_POSTS)).json()["items"] == []
    assert (await db_session.execute(select(Post.id, Post.user_id))).all() == [(post_id, WRITER)]
    assert await _rows(db_session) == []


async def test_通过并发布__通过修改(
    writer: httpx.AsyncClient,
    owner: httpx.AsyncClient,
    reader: httpx.AsyncClient,
    db_session: AsyncSession,
) -> None:
    post_id = await _published(db_session, title="新")
    submission = await _submit(writer, db_session, post_id)
    before = (await reader.get(_HELLO)).json()

    _approved(await _approve(owner, submission))

    after = (await reader.get(_HELLO)).json()
    assert (before["title"], after["title"]) == ("标题", "新")
    assert after["publishedAt"] == before["publishedAt"]
    assert after["updatedAt"] > before["updatedAt"]
    assert (await owner.get(_POSTS)).json()["items"] == []


async def test_通过并发布__首次发布时间在第二次通过后不变(
    writer: httpx.AsyncClient,
    owner: httpx.AsyncClient,
    reader: httpx.AsyncClient,
    db_session: AsyncSession,
) -> None:
    post_id = await _draft(db_session)
    _approved(await _approve(owner, await _submit(writer, db_session, post_id)))
    first = (await reader.get(_HELLO)).json()

    stale = await _save(writer, post_id, 3, title="旧窗口")
    saved = await _save(writer, post_id, 4, title="改过")
    assert await _shown(reader) == "标题"
    assert (await _send(writer, "submit", post_id, 5)).status_code == 200
    (row,) = await _rows(db_session)
    _approved(await _approve(owner, row["submission_id"]))
    second = (await reader.get(_HELLO)).json()

    _refused(stale, 409, "version_conflict")
    assert saved.status_code == 200, saved.text
    assert (second["title"], second["publishedAt"]) == ("改过", first["publishedAt"])


async def test_通过并发布__下线的文章重新公开(
    writer: httpx.AsyncClient,
    owner: httpx.AsyncClient,
    reader: httpx.AsyncClient,
    db_session: AsyncSession,
) -> None:
    post_id = await _published(db_session)
    before = (await reader.get(_HELLO)).json()
    assert (await _send(writer, "unpublish", post_id)).status_code == 200
    assert (await _send(writer, "submit", post_id, 4)).status_code == 200
    (row,) = await _rows(db_session)
    assert await _shown(reader) is None

    _approved(await _approve(owner, row["submission_id"]))

    after = (await reader.get(_HELLO)).json()
    assert (after["title"], after["publishedAt"]) == ("标题", before["publishedAt"])


async def test_通过并发布__读者看到的已经一样时也结束审核(
    writer: httpx.AsyncClient,
    owner: httpx.AsyncClient,
    reader: httpx.AsyncClient,
    db_session: AsyncSession,
) -> None:
    post_id = await _published(db_session, title="改过")
    submission = await _submit(writer, db_session, post_id)
    # nothing does this while a post waits; publishing then finds nothing to write
    await db_session.execute(update(Post).values(title="改过"))
    await db_session.commit()

    _approved(await _approve(owner, submission))

    assert await _rows(db_session) == []
    own = await _own(writer, post_id)
    assert (own["version"], own["review"]) == (3, None)
    assert await _shown(reader) == "改过"


async def test_通过并发布__地址被占用(
    writer: httpx.AsyncClient,
    owner: httpx.AsyncClient,
    reader: httpx.AsyncClient,
    db_session: AsyncSession,
) -> None:
    submission = await _submit(writer, db_session, await _draft(db_session))
    owners = await _draft(db_session, user_id=None, title="站长的")
    assert (await _send(owner, "publish", owners)).status_code == 200
    before = await _stored(db_session)

    response = await _approve(owner, submission)

    assert _field_errors(response, "slug_taken") == [("slug", "slug_taken")]
    assert await _stored(db_session) == before
    assert await _shown(reader) == "站长的"
    assert (await owner.get(_REVIEWS)).json()["total"] == 1


async def test_通过并发布__不符合填写要求的不公开也不结束审核(
    writer: httpx.AsyncClient,
    owner: httpx.AsyncClient,
    reader: httpx.AsyncClient,
    db_session: AsyncSession,
) -> None:
    submission = await _submit(writer, db_session, await _draft(db_session))
    # submitting refuses such a text, so it is put there by hand
    await db_session.execute(update(PostWorkingCopy).values(summary=" "))
    await db_session.commit()
    before = await _stored(db_session)

    response = await _approve(owner, submission)

    assert _field_errors(response) == [("summary", "required")]
    assert await _stored(db_session) == before
    assert await _shown(reader) is None


@pytest.mark.parametrize("mention", ["普通", "不带尺寸"])
async def test_提交的图片必须都在__提交后删图(
    writer: httpx.AsyncClient,
    owner: httpx.AsyncClient,
    reader: httpx.AsyncClient,
    db_session: AsyncSession,
    mention: str,
) -> None:
    image, name = await _upload(writer)
    body = f"![树](/media/{name})" if mention == "普通" else f"看 /media/{image.hex} 这张"
    submission = await _submit(writer, db_session, await _draft(db_session, body_markdown=body))
    assert (await writer.post(f"{_MEDIA}/{image}/delete")).status_code == 204
    before = await _stored(db_session)

    refused = await _approve(owner, submission)

    assert _field_errors(refused) == [("bodyMarkdown", "missing_image")]
    assert await _stored(db_session) == before
    assert await _shown(reader) is None
    assert (await owner.get(_REVIEWS)).json()["total"] == 1
    # the same submission passes once the image is back
    assert (await writer.post(f"{_MEDIA}/{image}/restore")).status_code == 200
    _approved(await _approve(owner, submission))
    assert (await reader.get(f"/api/v1/media/{name}")).content == _DATA


async def test_通过的就是看到的那一版__看的时候作者改了(
    writer: httpx.AsyncClient,
    owner: httpx.AsyncClient,
    reader: httpx.AsyncClient,
    db_session: AsyncSession,
) -> None:
    post_id = await _draft(db_session)
    seen = await _submit(writer, db_session, post_id)
    assert (await _send(writer, "withdraw", post_id)).status_code == 200
    assert (await _save(writer, post_id, 3, title="改过")).status_code == 200
    assert (await _send(writer, "submit", post_id, 4)).status_code == 200
    before = await _stored(db_session)

    for decision in ("approve", "return"):
        _refused(await _decide(owner, decision, seen), 409, "review_gone")

    assert await _stored(db_session) == before
    assert await _shown(reader) is None
    (row,) = await _rows(db_session)
    _approved(await _approve(owner, row["submission_id"]))
    assert await _shown(reader) == "改过"


@pytest.mark.parametrize("decision", ["approve", "return"])
@pytest.mark.parametrize("handled", ["approve", "return"])
async def test_通过的就是看到的那一版__处理过的不能再处理(
    writer: httpx.AsyncClient,
    owner: httpx.AsyncClient,
    db_session: AsyncSession,
    handled: str,
    decision: str,
) -> None:
    submission = await _submit(writer, db_session, await _draft(db_session))
    assert (await _decide(owner, handled, submission)).is_success
    before = await _stored(db_session)

    _refused(await _decide(owner, decision, submission), 409, "review_gone")

    assert await _stored(db_session) == before


@pytest.mark.parametrize("decision", ["approve", "return"])
async def test_通过的就是看到的那一版__没有的编号和不合格式的编号(
    owner: httpx.AsyncClient, decision: str
) -> None:
    _refused(await _decide(owner, decision, uuid.uuid4()), 409, "review_gone")
    _refused(await _decide(owner, decision, "hello"), 400, "validation_failed")


# Each happens after the owner's request has found the submission and before it has the lock.
_BETWEEN = [
    "撤回",
    "撤回后原样再提交",
    "撤回、改、再提交",
    "下线",
    "被另一个窗口通过",
    "被另一个窗口退回",
    "作者注销",
    "作者退出",
    "作者退出并保留",
    "版本变了",
    "换了作者",
    "归了站长",
    "已删除",
    "工作稿没了",
]


@pytest.mark.parametrize("decision", ["approve", "return"])
@pytest.mark.parametrize("change", _BETWEEN)
async def test_通过的就是看到的那一版__找到之后加锁之前变了(
    writer: httpx.AsyncClient,
    owner: httpx.AsyncClient,
    reader: httpx.AsyncClient,
    db_session: AsyncSession,
    monkeypatch: pytest.MonkeyPatch,
    change: str,
    decision: str,
) -> None:
    if change == "下线":
        post_id = await _published(db_session, title="改过")
    else:
        post_id = await _draft(db_session)
    submission = await _submit(writer, db_session, post_id)
    edits: dict[str, dict[str, Any]] = {
        "版本变了": {"version": 4, "title": "没看过"},
        "换了作者": {"user_id": WRITER_B},
        "归了站长": {"user_id": None},
        "已删除": {"deleted_at": datetime.now(UTC)},
    }
    actions: dict[str, Callable[[], Awaitable[httpx.Response]]] = {
        "撤回": lambda: _send(writer, "withdraw", post_id),
        "下线": lambda: _send(writer, "unpublish", post_id),
        "被另一个窗口通过": lambda: _approve(owner, submission),
        "被另一个窗口退回": lambda: _return(owner, submission, "另一个原因"),
        "作者注销": lambda: _delete_account(reader),
        "作者退出": lambda: _leave(writer, keep=False),
        "作者退出并保留": lambda: _leave(writer, keep=True),
    }
    found = review_repositories.find_submission
    after: list[Any] = []

    async def changed_just_after(session: AsyncSession, submission_id: uuid.UUID) -> Any:
        row = await found(session, submission_id)
        monkeypatch.setattr(review_repositories, "find_submission", found)
        if change in edits:
            await db_session.execute(update(PostWorkingCopy).values(**edits[change]))
            await db_session.commit()
        elif change == "工作稿没了":
            await db_session.execute(text("DELETE FROM post_reviews"))
            await db_session.execute(text("DELETE FROM post_working_copies"))
            await db_session.commit()
        elif change == "撤回后原样再提交":
            assert (await _send(writer, "withdraw", post_id)).is_success
            assert (await _send(writer, "submit", post_id)).is_success
        elif change == "撤回、改、再提交":
            assert (await _send(writer, "withdraw", post_id)).is_success
            assert (await _save(writer, post_id, 3, title="没看过")).is_success
            assert (await _send(writer, "submit", post_id, 4)).is_success
        else:
            assert (await actions[change]()).is_success
        after.append((await _stored(db_session), await _shown(reader)))
        return row

    monkeypatch.setattr(review_repositories, "find_submission", changed_just_after)

    response = await _decide(owner, decision, submission)

    _refused(response, 409, "review_gone")
    assert after == [(await _stored(db_session), await _shown(reader))]
    assert after[0][1] == ("标题" if change == "被另一个窗口通过" else None)


@pytest.mark.parametrize("decision", ["approve", "return"])
@pytest.mark.parametrize(
    "change",
    [{"version": 4}, {"user_id": WRITER_B}, {"user_id": None}, {"deleted_at": datetime.now(UTC)}],
    ids=["版本变了", "换了作者", "归了站长", "已删除"],
)
async def test_通过的就是看到的那一版__不是提交时的工作稿就不处理(
    writer: httpx.AsyncClient,
    owner: httpx.AsyncClient,
    reader: httpx.AsyncClient,
    db_session: AsyncSession,
    change: dict[str, Any],
    decision: str,
) -> None:
    submission = await _submit(writer, db_session, await _draft(db_session))
    await db_session.execute(update(PostWorkingCopy).values(**change))
    await db_session.commit()
    before = await _stored(db_session)

    _refused(await _decide(owner, decision, submission), 409, "review_gone")

    assert await _stored(db_session) == before
    assert await _shown(reader) is None


@pytest.mark.parametrize("first", ["approve", "return"])
async def test_通过的就是看到的那一版__两个窗口同时审(
    writer: httpx.AsyncClient,
    owner: httpx.AsyncClient,
    reader: httpx.AsyncClient,
    db_session: AsyncSession,
    first: str,
) -> None:
    post_id = await _draft(db_session)
    submission = await _submit(writer, db_session, post_id)
    second = "return" if first == "approve" else "approve"

    won, lost = await overlapped(
        db_session,
        _decide(owner, first, submission),
        _decide(owner, second, submission),
        table="post_reviews",
    )

    assert won.is_success, won.text
    _refused(lost, 409, "review_gone")
    review = (await _own(writer, post_id))["review"]
    if first == "approve":
        assert (await _shown(reader), review, await _rows(db_session)) == ("标题", None, [])
    else:
        assert await _shown(reader) is None
        assert (review["state"], review["reason"]) == ("returned", _REASON)


async def test_通过的就是看到的那一版__同时通过两次只有一次(
    writer: httpx.AsyncClient,
    owner: httpx.AsyncClient,
    reader: httpx.AsyncClient,
    db_session: AsyncSession,
) -> None:
    post_id = await _draft(db_session)
    submission = await _submit(writer, db_session, post_id)

    won, lost = await overlapped(
        db_session, _approve(owner, submission), _approve(owner, submission), table="post_reviews"
    )

    _approved(won)
    _refused(lost, 409, "review_gone")
    assert (await _shown(reader), (await _own(writer, post_id))["version"]) == ("标题", 4)


@pytest.mark.parametrize("approve_first", [True, False], ids=["通过在前", "撤回在前"])
async def test_通过的就是看到的那一版__通过与撤回同时到达(
    writer: httpx.AsyncClient,
    owner: httpx.AsyncClient,
    reader: httpx.AsyncClient,
    db_session: AsyncSession,
    approve_first: bool,
) -> None:
    post_id = await _draft(db_session)
    submission = await _submit(writer, db_session, post_id)
    approve, withdraw = _approve(owner, submission), _send(writer, "withdraw", post_id)

    won, lost = await overlapped(
        db_session,
        *((approve, withdraw) if approve_first else (withdraw, approve)),
        table="post_reviews",
    )

    assert won.status_code == 200, won.text
    _refused(lost, 409, "version_conflict" if approve_first else "review_gone")
    assert await _shown(reader) == ("标题" if approve_first else None)
    own = await _own(writer, post_id)
    assert (own["status"], own["version"]) == (("published", 4) if approve_first else ("draft", 3))
    assert await _rows(db_session) == []


@pytest.mark.parametrize("approve_first", [True, False], ids=["通过在前", "撤回在前"])
async def test_通过的就是看到的那一版__通过与撤回修改再提交同时到达(
    writer: httpx.AsyncClient,
    owner: httpx.AsyncClient,
    reader: httpx.AsyncClient,
    db_session: AsyncSession,
    approve_first: bool,
) -> None:
    post_id = await _draft(db_session)
    submission = await _submit(writer, db_session, post_id)

    async def change() -> list[httpx.Response]:
        return [
            await _send(writer, "withdraw", post_id),
            await _save(writer, post_id, 3, title="没看过"),
            await _send(writer, "submit", post_id, 4 if not approve_first else 3),
        ]

    approve, changed = _approve(owner, submission), change()
    responses = await overlapped(
        db_session,
        *((approve, changed) if approve_first else (changed, approve)),
        table="post_reviews",
    )

    approval, changes = responses if approve_first else reversed(responses)
    if approve_first:
        _approved(approval)
        for refused in changes:
            _refused(refused, 409, "version_conflict")
        assert (await _shown(reader), await _rows(db_session)) == ("标题", [])
    else:
        _refused(approval, 409, "review_gone")
        assert [r.status_code for r in changes] == [200] * 3
        assert await _shown(reader) is None
        (row,) = await _rows(db_session)
        assert (row["state"], row["version"]) == ("pending", 4)
        assert str(row["submission_id"]) != submission


async def test_通过的就是看到的那一版__通过时保存(
    writer: httpx.AsyncClient,
    owner: httpx.AsyncClient,
    reader: httpx.AsyncClient,
    db_session: AsyncSession,
) -> None:
    post_id = await _draft(db_session)
    submission = await _submit(writer, db_session, post_id)

    approved, saved = await overlapped(
        db_session, _approve(owner, submission), _save(writer, post_id, 3, title="没看过")
    )

    _approved(approved)
    _refused(saved, 409, "version_conflict")
    assert (await _shown(reader), (await _own(writer, post_id))["title"]) == ("标题", "标题")


@pytest.mark.parametrize("approve_first", [True, False], ids=["通过在前", "下线在前"])
async def test_等待审核时下线__通过与下线同时到达(
    writer: httpx.AsyncClient,
    owner: httpx.AsyncClient,
    reader: httpx.AsyncClient,
    db_session: AsyncSession,
    approve_first: bool,
) -> None:
    post_id = await _published(db_session, title="改过")
    submission = await _submit(writer, db_session, post_id)
    approve, unpublish = _approve(owner, submission), _send(writer, "unpublish", post_id)

    won, lost = await overlapped(
        db_session,
        *((approve, unpublish) if approve_first else (unpublish, approve)),
        table="post_reviews",
    )

    assert won.status_code == 200, won.text
    _refused(lost, 409, "version_conflict" if approve_first else "review_gone")
    assert await _shown(reader) == ("改过" if approve_first else None)
    assert (await _own(writer, post_id))["status"] == (
        "published" if approve_first else "unpublished"
    )
    assert await _rows(db_session) == []


async def test_等待审核时下线__下线后站长通过(
    writer: httpx.AsyncClient,
    owner: httpx.AsyncClient,
    reader: httpx.AsyncClient,
    db_session: AsyncSession,
) -> None:
    post_id = await _published(db_session, title="改过")
    submission = await _submit(writer, db_session, post_id)
    assert (await _send(writer, "unpublish", post_id)).status_code == 200
    before = await _stored(db_session)

    _refused(await _approve(owner, submission), 409, "review_gone")

    assert await _stored(db_session) == before
    assert await _shown(reader) is None


@pytest.mark.parametrize("approve_first", [True, False], ids=["通过在前", "站长发布在前"])
async def test_通过并发布__与站长用同一地址发布同时到达(
    writer: httpx.AsyncClient,
    owner: httpx.AsyncClient,
    reader: httpx.AsyncClient,
    db_session: AsyncSession,
    approve_first: bool,
) -> None:
    post_id = await _draft(db_session)
    submission = await _submit(writer, db_session, post_id)
    owners = await _draft(db_session, user_id=None, title="站长的")
    approve, publish = _approve(owner, submission), _send(owner, "publish", owners)

    won, lost = await overlapped(
        db_session, *((approve, publish) if approve_first else (publish, approve))
    )

    assert won.status_code == 200, won.text
    assert _field_errors(lost, "slug_taken") == [("slug", "slug_taken")]
    assert await _shown(reader) == ("标题" if approve_first else "站长的")
    public = (await db_session.scalars(select(Post.id))).all()
    assert public == [post_id if approve_first else owners]
    # refused in the middle of publishing, the submission still waits
    assert [row["state"] for row in await _rows(db_session)] == (
        [] if approve_first else ["pending"]
    )


@pytest.mark.parametrize("approve_first", [True, False], ids=["通过在前", "删图在前"])
async def test_提交的图片必须都在__通过与删图同时到达(
    writer: httpx.AsyncClient,
    owner: httpx.AsyncClient,
    reader: httpx.AsyncClient,
    db_session: AsyncSession,
    approve_first: bool,
) -> None:
    post_id, image = await _with_image(writer, db_session)
    submission = await _submit(writer, db_session, post_id)
    name = (await _own(writer, post_id))["bodyMarkdown"].partition("/media/")[2].rstrip(")")
    approve, delete = _approve(owner, submission), writer.post(f"{_MEDIA}/{image}/delete")

    responses = await overlapped(
        db_session,
        *((approve, delete) if approve_first else (delete, approve)),
        table="media, post_working_copies",
    )

    # the deletion was not committed yet when the images were looked for
    assert [r.status_code for r in responses] == ([200, 204] if approve_first else [204, 200])
    assert (await _shown(reader), await _rows(db_session)) == ("标题", [])
    assert (await reader.get(f"/api/v1/media/{name}")).status_code == 404
    other = await writer.put(f"{_MEDIA}/{image}", content=png(20, 10, text=True))
    _refused(other, 409, "id_in_use")
    assert (await reader.get(f"/api/v1/media/{name}")).status_code == 404


async def test_作者注销时删除审核记录__注销后通过(
    writer: httpx.AsyncClient,
    owner: httpx.AsyncClient,
    reader: httpx.AsyncClient,
    db_session: AsyncSession,
) -> None:
    post_id, image = await _with_image(writer, db_session)
    submission = await _submit(writer, db_session, post_id)
    await _returned(db_session, await _draft(db_session, slug="other"))
    assert (await _delete_account(reader)).status_code == 204
    before = await _stored(db_session)

    async def nothing_to_decide() -> None:
        await _nothing_left(owner, submission, image)
        for decision in ("approve", "return"):
            _refused(await _decide(owner, decision, submission), 409, "review_gone")
        assert await _stored(db_session) == before
        assert await _shown(reader) is None

    await nothing_to_decide()
    assert await purge_deleted_accounts(db_session, datetime.now(UTC) + timedelta(days=2)) == 1
    await db_session.commit()
    assert await is_deleted(db_session, WRITER) is False
    await nothing_to_decide()
    assert await _rows(db_session) == []


@pytest.mark.parametrize("decision", ["approve", "return"])
@pytest.mark.parametrize("notice_first", [True, False], ids=["注销在前", "站长在前"])
async def test_作者注销时删除审核记录__注销与站长处理同时到达(
    writer: httpx.AsyncClient,
    owner: httpx.AsyncClient,
    reader: httpx.AsyncClient,
    db_session: AsyncSession,
    notice_first: bool,
    decision: str,
) -> None:
    submission = await _submit(writer, db_session, await _draft(db_session))
    decide, notice = _decide(owner, decision, submission), _delete_account(reader)
    # returning changes no working copy, so it is held at the reviews
    table = "post_reviews" if decision == "return" and not notice_first else "post_working_copies"

    responses = await overlapped(
        db_session, *((notice, decide) if notice_first else (decide, notice)), table=table
    )

    noticed, decided = responses if notice_first else reversed(responses)
    assert noticed.status_code == 204
    if notice_first:
        _refused(decided, 409, "review_gone")
    else:
        assert decided.is_success, decided.text
    assert await _rows(db_session) == []
    # approved first, it was public, and then went with the rest of the account's content
    public = decision == "approve" and not notice_first
    posts = (await db_session.execute(select(Post.status, Post.user_id, Post.title))).all()
    assert posts == ([("unpublished", "removed", "已删除")] if public else [])
    assert await _shown(reader) is None


@pytest.mark.parametrize("decision", ["approve", "return"])
async def test_作者注销时删除审核记录__没有记录可删时不算通过(
    writer: httpx.AsyncClient,
    owner: httpx.AsyncClient,
    reader: httpx.AsyncClient,
    db_session: AsyncSession,
    monkeypatch: pytest.MonkeyPatch,
    decision: str,
) -> None:
    submission = await _submit(writer, db_session, await _draft(db_session))

    async def erased_just_after(session: AsyncSession, post_id: uuid.UUID) -> PostReview | None:
        # without the row's lock, and by hand: a notice would wait for the list row held here
        statement = select(PostReview).where(PostReview.post_id == post_id)
        review = (await session.execute(statement)).scalar_one_or_none()
        await db_session.execute(text("DELETE FROM post_reviews"))
        await db_session.commit()
        return review

    monkeypatch.setattr(review_repositories, "lock_state", erased_just_after)

    _refused(await _decide(owner, decision, submission), 409, "review_gone")

    assert await _rows(db_session) == []
    assert await _shown(reader) is None
    assert (await db_session.scalars(select(Post.id))).all() == []


async def test_退回并写原因__退回后再提交(
    writer: httpx.AsyncClient,
    owner: httpx.AsyncClient,
    reader: httpx.AsyncClient,
    db_session: AsyncSession,
    caplog: pytest.LogCaptureFixture,
) -> None:
    post_id = await _published(db_session, title="改过")
    submission = await _submit(writer, db_session, post_id)
    before = await _own(writer, post_id)
    caplog.clear()

    returned = await _return(owner, submission, f" \n{_REASON}\n第二行\r\n ")

    assert (returned.status_code, returned.content) == (204, b""), returned.text
    assert [record for record in caplog.records if record.name.startswith("app.")] == []
    reason = f"{_REASON}\n第二行"
    after = await _own(writer, post_id)
    # nothing else of the post moved, its version included
    assert after == before | {"review": before["review"] | {"state": "returned", "reason": reason}}
    assert await _shown(reader) == "标题"
    assert (await owner.get(_REVIEWS)).json()["total"] == 0

    assert (await _save(writer, post_id, 3, title="补了出处")).status_code == 200
    again = await _send(writer, "submit", post_id, 4)
    assert again.json()["review"]["state"] == "pending"
    assert _REASON not in str(await _stored(db_session))
    (row,) = await _rows(db_session)
    _approved(await _approve(owner, row["submission_id"]))
    assert await _shown(reader) == "补了出处"


async def test_退回并写原因__只留最近一次(
    writer: httpx.AsyncClient, owner: httpx.AsyncClient, db_session: AsyncSession
) -> None:
    post_id = await _draft(db_session)
    for reason in ("第一次", "第二次"):
        submission = await _submit(writer, db_session, post_id)
        assert (await _return(owner, submission, reason)).status_code == 204

    (row,) = await _rows(db_session)
    assert (row["state"], row["reason"]) == ("returned", "第二次")


@pytest.mark.parametrize(
    ("body", "code"),
    [
        ({"reason": ""}, "required"),
        ({"reason": " \n\u3000"}, "required"),
        ({"reason": "字" * 501}, "too_long"),
        ({"reason": "前\x00后"}, "invalid_format"),
        ({"reason": "前\ud800后"}, "invalid_format"),
        ({}, "required"),
        ({"reason": None}, "invalid_format"),
    ],
    ids=["空", "空白", "501字", "NUL", "孤立代理项", "没有写", "null"],
)
async def test_退回并写原因__空原因(
    writer: httpx.AsyncClient,
    owner: httpx.AsyncClient,
    db_session: AsyncSession,
    body: dict[str, str | None],
    code: str,
) -> None:
    submission = await _submit(writer, db_session, await _draft(db_session))
    before = await _stored(db_session)

    # escaped JSON, the only way a lone surrogate can reach the server
    response = await owner.post(
        f"{_REVIEWS}/{submission}/return",
        content=json.dumps(body),
        headers={"Content-Type": "application/json"},
    )

    assert _field_errors(response) == [("reason", code)]
    assert await _stored(db_session) == before


async def test_退回并写原因__多出的字段(
    writer: httpx.AsyncClient, owner: httpx.AsyncClient, db_session: AsyncSession
) -> None:
    submission = await _submit(writer, db_session, await _draft(db_session))
    before = await _stored(db_session)

    response = await owner.post(
        f"{_REVIEWS}/{submission}/return", json={"reason": _REASON, "note": "多出的"}
    )

    assert _field_errors(response) == [("body", "invalid_format")]
    assert await _stored(db_session) == before


async def test_退回并写原因__太长的原因不回显也不进日志(
    writer: httpx.AsyncClient,
    owner: httpx.AsyncClient,
    db_session: AsyncSession,
    caplog: pytest.LogCaptureFixture,
    capsys: pytest.CaptureFixture[str],
) -> None:
    caplog.set_level(logging.DEBUG)
    submission = await _submit(writer, db_session, await _draft(db_session))

    response = await _return(owner, submission, "绝密词丙" * 200)

    assert _field_errors(response) == [("reason", "too_long")]
    captured = capsys.readouterr()
    logged = captured.out + captured.err + caplog.text
    # the service's own line about the submission, so that an empty log cannot pass; the address
    # of the request would not do, for the test's client logs that too
    assert "review_submitted" in logged
    assert traces_of("绝密词丙", response.text) == traces_of("绝密词丙", logged) == []


async def test_退回并写原因__500字不算首尾空白(
    writer: httpx.AsyncClient, owner: httpx.AsyncClient, db_session: AsyncSession
) -> None:
    submission = await _submit(writer, db_session, await _draft(db_session))

    response = await _return(owner, submission, f"  {'字' * 500}\n")

    assert response.status_code == 204, response.text
    assert [row["reason"] for row in await _rows(db_session)] == ["字" * 500]


async def test_退回并写原因__别人看不到原因(
    writer: httpx.AsyncClient,
    owner: httpx.AsyncClient,
    reader: httpx.AsyncClient,
    app: FastAPI,
    db_session: AsyncSession,
) -> None:
    post_id = await _draft(db_session)
    submission = await _submit(writer, db_session, post_id)
    assert (await _return(owner, submission)).status_code == 204

    async with same_app_client(app, sub=WRITER_B) as other:
        theirs = await other.get(f"{_POSTS}/{post_id}")
        missing = await other.get(f"{_POSTS}/{uuid.uuid4()}")
        listed = await other.get(_POSTS)
    public = await reader.get(_HELLO)
    nowhere = await reader.get(f"{_PUBLIC}/no-such")

    assert (theirs.status_code, theirs.content) == (404, missing.content)
    assert (public.status_code, public.content) == (404, nowhere.content)
    for response in (theirs, listed, public):
        assert _REASON not in response.text


@pytest.mark.parametrize("decision", ["approve", "return"])
@pytest.mark.parametrize("origin", [None, "https://evil.example"])
async def test_审核接口只对站长开放__写请求要带本站来源(
    writer: httpx.AsyncClient,
    app: FastAPI,
    db_session: AsyncSession,
    decision: str,
    origin: str | None,
) -> None:
    submission = await _submit(writer, db_session, await _draft(db_session))
    before = await _stored(db_session)
    answers = []
    for sub in (AUTHOR, WRITER):
        async with same_app_client(app, sub=None) as client:
            client.headers["Cookie"] = f"cx_access={token(sub=sub)}"
            if origin:
                client.headers["Origin"] = origin
            answers.append(await _decide(client, decision, submission))

    _refused(answers[0], 403, "origin_not_allowed")
    assert answers[1].status_code == 404
    assert "code" not in answers[1].json()
    assert await _stored(db_session) == before


async def test_通过并发布__旧地址仍指向这篇(
    writer: httpx.AsyncClient,
    owner: httpx.AsyncClient,
    reader: httpx.AsyncClient,
    db_session: AsyncSession,
) -> None:
    post_id = await _published(db_session, slug="moved")
    submission = await _submit(writer, db_session, post_id)

    response = await _approve(owner, submission)

    assert response.json() == {"publicUrl": "https://blog.curryxu.com/posts/moved/"}
    old = await reader.get(_HELLO)
    assert (old.status_code, old.headers["location"]) == (301, f"{_PUBLIC}/moved")


_PROFILE = "/api/v1/admin/profile"
_AUTHORS = "/api/v1/authors"
_NEW_SEEN = seen_of("jia", "林二")


@pytest.fixture
def profiles_on(app: FastAPI) -> None:
    """So that the writer can change their profile, and readers see the names."""
    on = {"author_profiles_enabled": True}
    app.state.settings = app.state.settings.model_copy(update=on)


async def _profile(session: AsyncSession, handle: str = "jia") -> dict[str, Any]:
    """The profile row as stored now, every column."""
    statement = select(AuthorProfile.__table__).where(AuthorProfile.handle == handle)
    row = dict((await session.execute(statement)).mappings().one())
    await session.rollback()
    return row


def _public_and_waiting(row: dict[str, Any]) -> tuple[Any, ...]:
    columns = ("name", "bio", "proposed_name", "proposed_bio", "proposal_reason")
    return tuple(row[column] for column in columns)


async def _rename(client: httpx.AsyncClient, name: str, bio: str = "") -> httpx.Response:
    response = await client.put(_PROFILE, json={"name": name, "bio": bio})
    assert response.status_code == 200, response.text
    return response


async def _detail_profile(owner: httpx.AsyncClient, submission: object) -> dict[str, Any] | None:
    response = await owner.get(f"{_REVIEWS}/{submission}")
    assert response.status_code == 200, response.text
    profile: dict[str, Any] | None = response.json()["profile"]
    return profile


async def _byline(reader: httpx.AsyncClient) -> tuple[str | None, int, str | None]:
    """The name under the post, the status of the writer's page, and the name on it."""
    post = await reader.get(_HELLO)
    page = await reader.get(f"{_AUTHORS}/jia")
    return (
        post.json()["author"]["name"] if post.status_code == 200 else None,
        page.status_code,
        page.json()["name"] if page.status_code == 200 else None,
    )


@pytest.mark.usefixtures("profiles_on")
async def test_文章带着新笔名一起审__第一篇文章(
    writer: httpx.AsyncClient,
    owner: httpx.AsyncClient,
    reader: httpx.AsyncClient,
    db_session: AsyncSession,
) -> None:
    await _rename(writer, "乙一", "写菜谱")
    submission = await _submit(writer, db_session, await _draft(db_session))
    before = await _profile(db_session)
    seen = await _detail_profile(owner, submission)
    assert await _byline(reader) == (None, 404, None)

    response = await _approve(owner, submission, seen_of("jia", "乙一", "写菜谱"))

    _approved(response)
    assert seen == {
        "handle": "jia",
        "name": "乙一",
        "bio": "写菜谱",
        "current": None,
        "seen": seen_of("jia", "乙一", "写菜谱"),
        "changed": True,
        "first": True,
        "mixedScripts": False,
        "uncommonLetters": False,
    }
    assert await _byline(reader) == ("乙一", 200, "乙一")
    assert await _profile(db_session) == before  # nothing of the profile had to change


@pytest.mark.usefixtures("profiles_on")
async def test_文章带着新笔名一起审__等待中的新笔名随文章公开(
    writer: httpx.AsyncClient,
    owner: httpx.AsyncClient,
    reader: httpx.AsyncClient,
    db_session: AsyncSession,
) -> None:
    post_id = await _published(db_session, title="改过")
    await _rename(writer, "林二")
    submission = await _submit(writer, db_session, post_id)
    seen = await _detail_profile(owner, submission)
    assert await _byline(reader) == ("甲", 200, "甲")

    _approved(await _approve(owner, submission, _NEW_SEEN))

    assert seen == {
        "handle": "jia",
        "name": "林二",
        "bio": "",
        "current": {"name": "甲", "bio": ""},
        "seen": _NEW_SEEN,
        "changed": True,
        "first": False,
        "mixedScripts": False,
        "uncommonLetters": False,
    }
    assert await _byline(reader) == ("林二", 200, "林二")
    row = await _profile(db_session)
    assert _public_and_waiting(row) == ("林二", "", None, None, None)
    assert row["proposed_at"] is None


@pytest.mark.usefixtures("profiles_on")
async def test_审核页写明会一起公开的资料__文章全下线时不说现在公开的是什么(
    writer: httpx.AsyncClient,
    owner: httpx.AsyncClient,
    reader: httpx.AsyncClient,
    db_session: AsyncSession,
) -> None:
    post_id = await _published(db_session, status="unpublished", title="改过")
    await _rename(writer, "林二")
    submission = await _submit(writer, db_session, post_id)

    seen = await _detail_profile(owner, submission)

    assert await _byline(reader) == (None, 404, None)
    assert seen is not None
    assert (seen["name"], seen["changed"], seen["first"]) == ("林二", True, False)
    assert seen["current"] is None  # readers see neither the name nor the bio


@pytest.mark.usefixtures("profiles_on")
async def test_文章带着新笔名一起审__资料没有变化(
    writer: httpx.AsyncClient,
    owner: httpx.AsyncClient,
    reader: httpx.AsyncClient,
    db_session: AsyncSession,
) -> None:
    submission = await _submit(writer, db_session, await _published(db_session, title="改过"))
    before = await _profile(db_session)
    seen = await _detail_profile(owner, submission)

    _approved(await _approve(owner, submission))

    assert seen == {
        "handle": "jia",
        "name": "甲",
        "bio": "",
        "current": None,
        "seen": _SEEN,
        "changed": False,
        "first": False,
        "mixedScripts": False,
        "uncommonLetters": False,
    }
    assert await _shown(reader) == "改过"
    assert await _profile(db_session) == before


@pytest.mark.usefixtures("profiles_on")
async def test_文章带着新笔名一起审__被退回的资料不随文章公开(
    writer: httpx.AsyncClient,
    owner: httpx.AsyncClient,
    reader: httpx.AsyncClient,
    db_session: AsyncSession,
) -> None:
    post_id = await _published(db_session, title="改过")
    await _rename(writer, "林二")
    await db_session.execute(
        update(AuthorProfile)
        .where(AuthorProfile.handle == "jia")
        .values(proposed_at=None, proposal_reason="不能冒充别人")
    )
    await db_session.commit()
    submission = await _submit(writer, db_session, post_id)
    before = await _profile(db_session)
    seen = await _detail_profile(owner, submission)

    refused = await _approve(owner, submission, _NEW_SEEN)
    _approved(await _approve(owner, submission))

    assert seen is not None
    assert (seen["name"], seen["seen"], seen["changed"]) == ("甲", _SEEN, False)
    _refused(refused, 409, "profile_changed")
    assert await _byline(reader) == ("甲", 200, "甲")
    assert await _profile(db_session) == before


@pytest.mark.usefixtures("profiles_on")
@pytest.mark.parametrize("published", [False, True], ids=["第一篇", "公开过"])
async def test_文章带着新笔名一起审__看的时候资料变了(
    writer: httpx.AsyncClient,
    owner: httpx.AsyncClient,
    reader: httpx.AsyncClient,
    db_session: AsyncSession,
    published: bool,
) -> None:
    post_id = await (_published if published else _draft)(
        db_session, **({"title": "改过"} if published else {})
    )
    submission = await _submit(writer, db_session, post_id)
    seen = await _detail_profile(owner, submission)
    assert seen is not None
    await _rename(writer, "甲", "看过以后改的简介")
    before = (await _stored(db_session), await _profile(db_session), await _byline(reader))

    response = await _approve(owner, submission, seen["seen"])

    _refused(response, 409, "profile_changed")
    assert response.json()["message"] == "作者刚改了资料，请重新看一遍再决定"
    assert (await _stored(db_session), await _profile(db_session), await _byline(reader)) == before
    assert (await owner.get(_REVIEWS)).json()["total"] == 1


@pytest.mark.usefixtures("profiles_on")
@pytest.mark.parametrize(
    "body",
    [None, {}, {"profileSeen": None}, {"profileSeen": _SEEN, "note": "多出的"}],
    ids=["没有正文", "没有写", "null", "多出的字段"],
)
async def test_文章带着新笔名一起审__通过时没说看到的是哪一份(
    writer: httpx.AsyncClient,
    owner: httpx.AsyncClient,
    reader: httpx.AsyncClient,
    db_session: AsyncSession,
    body: dict[str, Any] | None,
) -> None:
    submission = await _submit(writer, db_session, await _draft(db_session))
    before = (await _stored(db_session), await _profile(db_session))

    response = await owner.post(f"{_REVIEWS}/{submission}/approve", json=body)

    _refused(response, 400, "validation_failed")
    assert (await _stored(db_session), await _profile(db_session)) == before
    assert await _shown(reader) is None


# The owner is not compared with the writers, so may take a name that one of them waits with.
# One who never published holds the name itself, which the index keeps from the owner.
@pytest.mark.usefixtures("profiles_on")
@pytest.mark.parametrize(
    ("published", "asked", "owners"),
    [(True, "林二", "林二"), (True, "Anna", "\u0410nna"), (False, "Anna", "\u0410nna")],
    ids=["公开过-同名", "公开过-形近", "第一篇-形近"],
)
async def test_文章带着新笔名一起审__通过时笔名已被占用(
    writer: httpx.AsyncClient,
    owner: httpx.AsyncClient,
    reader: httpx.AsyncClient,
    db_session: AsyncSession,
    published: bool,
    asked: str,
    owners: str,
) -> None:
    await make_profile(db_session, "curry", "站长", user_id=None)
    post_id = await (_published if published else _draft)(
        db_session, **({"title": "改过"} if published else {})
    )
    await _rename(writer, asked)
    submission = await _submit(writer, db_session, post_id)
    await _rename(owner, owners)
    before = (await _stored(db_session), await _profile(db_session), await _shown(reader))

    response = await _approve(owner, submission, seen_of("jia", asked))

    assert _field_errors(response) == [("name", "name_taken")]
    assert (await _stored(db_session), await _profile(db_session), await _shown(reader)) == before
    assert (await owner.get(_REVIEWS)).json()["total"] == 1


@pytest.mark.usefixtures("profiles_on")
async def test_文章带着新笔名一起审__唯一索引拦下的重名也是name_taken(
    writer: httpx.AsyncClient,
    owner: httpx.AsyncClient,
    db_session: AsyncSession,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    await make_profile(db_session, "curry", "站长", user_id=None)
    post_id = await _published(db_session, title="改过")
    await _rename(writer, "林二")
    submission = await _submit(writer, db_session, post_id)
    await _rename(owner, "林二")
    before = (await _stored(db_session), await _profile(db_session))
    # the second safeguard, should the comparison ever let one through
    monkeypatch.setattr(names, "alike", lambda new, old: False)

    response = await _approve(owner, submission, _NEW_SEEN)

    assert _field_errors(response) == [("name", "name_taken")]
    assert (await _stored(db_session), await _profile(db_session)) == before


@pytest.mark.usefixtures("profiles_on")
@pytest.mark.parametrize("gone", ["从来没有", "看过以后没了", "读过以后没了"])
async def test_文章带着新笔名一起审__作者还没有资料(
    writer: httpx.AsyncClient,
    owner: httpx.AsyncClient,
    reader: httpx.AsyncClient,
    db_session: AsyncSession,
    monkeypatch: pytest.MonkeyPatch,
    gone: str,
) -> None:
    async def remove() -> None:
        await db_session.execute(delete(AuthorProfile).where(AuthorProfile.user_id == WRITER))
        await db_session.commit()

    if gone == "从来没有":
        await remove()
    submission = await _submit(writer, db_session, await _draft(db_session))
    seen = await _detail_profile(owner, submission)
    assert (seen is None) == (gone == "从来没有")
    if gone == "看过以后没了":
        await remove()
    elif gone == "读过以后没了":
        found = author_repositories.find_own_profile

        async def removed_just_after(
            session: AsyncSession, user_id: str | None, *, lock: bool = False
        ) -> AuthorProfile | None:
            row = await found(session, user_id, lock=lock)
            monkeypatch.setattr(author_repositories, "find_own_profile", found)
            await remove()
            return row

        monkeypatch.setattr(author_repositories, "find_own_profile", removed_just_after)
    before = await _stored(db_session)

    response = await _approve(owner, submission)

    _refused(response, 409, "profile_missing")
    assert response.json()["message"] == "这位作者还没有填笔名，填好以后才能通过"
    assert await _stored(db_session) == before
    assert await _shown(reader) is None
    assert (await owner.get(_REVIEWS)).json()["total"] == 1


@pytest.mark.usefixtures("profiles_on")
@pytest.mark.parametrize("save_first", [True, False], ids=["改资料在前", "通过在前"])
@pytest.mark.parametrize("published", [False, True], ids=["第一篇", "公开过"])
async def test_文章带着新笔名一起审__改资料与通过同时到达(
    writer: httpx.AsyncClient,
    owner: httpx.AsyncClient,
    reader: httpx.AsyncClient,
    db_session: AsyncSession,
    published: bool,
    save_first: bool,
) -> None:
    """A writer who never published saves at once into what readers will see, so the approval
    has to hold the profile row before it publishes (design D2, D4). Only the bio changes, so the
    save does not ask for `pen-names`, which would make the two take turns anyway."""
    post_id = await (_published if published else _draft)(
        db_session, **({"title": "改过"} if published else {})
    )
    if published:
        await _rename(writer, "甲", "看过的简介")
    submission = await _submit(writer, db_session, post_id)
    approve = _approve(owner, submission, seen_of("jia", "甲", "看过的简介" if published else ""))
    save = writer.put(_PROFILE, json={"name": "甲", "bio": "没看过"})

    # whoever comes first is stopped at its write, holding the profile row
    responses = await overlapped(
        db_session,
        *((save, approve) if save_first else (approve, save)),
        table="author_profiles" if save_first else "posts",
    )

    saved, approval = responses if save_first else reversed(responses)
    assert saved.status_code == 200, saved.text
    row = await _profile(db_session)
    if save_first:
        _refused(approval, 409, "profile_changed")
        assert await _shown(reader) == ("标题" if published else None)
        assert [review["state"] for review in await _rows(db_session)] == ["pending"]
        if published:
            assert await _byline(reader) == ("甲", 200, "甲")
        else:
            assert await _byline(reader) == (None, 404, None)
    else:
        _approved(approval)
        assert await _byline(reader) == ("甲", 200, "甲")
        page = (await reader.get(f"{_AUTHORS}/jia")).json()
        assert page["bio"] == ("看过的简介" if published else "")
        # saved after the post was public, so it waits
        assert row["proposed_bio"] == "没看过"


@pytest.mark.usefixtures("profiles_on")
async def test_文章带着新笔名一起审__站长同时改成形近的笔名(
    writer: httpx.AsyncClient,
    owner: httpx.AsyncClient,
    reader: httpx.AsyncClient,
    db_session: AsyncSession,
) -> None:
    """The approval waits for `pen-names`, and compares only once the owner's name is stored."""
    await make_profile(db_session, "curry", "站长", user_id=None)
    await _rename(writer, "Anna")
    submission = await _submit(writer, db_session, await _draft(db_session))

    renamed, approval = await overlapped(
        db_session,
        _rename(owner, "\u0410nna"),
        _approve(owner, submission, seen_of("jia", "Anna")),
        table="author_profiles",
    )

    assert renamed.status_code == 200
    assert _field_errors(approval) == [("name", "name_taken")]
    assert await _shown(reader) is None


@pytest.mark.usefixtures("profiles_on")
async def test_文章带着新笔名一起审__读过以后才要比对笔名的不通过(
    writer: httpx.AsyncClient,
    owner: httpx.AsyncClient,
    reader: httpx.AsyncClient,
    db_session: AsyncSession,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """The name waits again between the first read and the row lock, too late for `pen-names`."""
    submission = await _submit(writer, db_session, await _published(db_session, title="改过"))
    found = author_repositories.find_own_profile

    async def renamed_just_after(
        session: AsyncSession, user_id: str | None, *, lock: bool = False
    ) -> AuthorProfile | None:
        row = await found(session, user_id, lock=lock)
        monkeypatch.setattr(author_repositories, "find_own_profile", found)
        await _rename(writer, "林二")
        return row

    monkeypatch.setattr(author_repositories, "find_own_profile", renamed_just_after)

    response = await _approve(owner, submission, _NEW_SEEN)

    _refused(response, 409, "profile_changed")
    assert await _byline(reader) == ("甲", 200, "甲")
    assert (await _profile(db_session))["proposed_name"] == "林二"

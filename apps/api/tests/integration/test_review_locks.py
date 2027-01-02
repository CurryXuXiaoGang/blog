"""While a post waits for review its text stays as submitted; only taking it back or taking the
post away from readers ends the wait."""

from __future__ import annotations

import uuid
from collections.abc import AsyncIterator
from datetime import UTC, datetime
from typing import Any

import httpx
import pytest
from sqlalchemy.ext.asyncio import AsyncSession

from app.content.admin_service import AdminService
from tests.integration.admin_client import SITE, WRITER, add_writer, admin_client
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
_PUBLIC = "/api/v1/posts"
_SAME = {"slug": "hello", "title": "标题", "summary": "摘要", "bodyMarkdown": "正文"}
_REASON = "请注明出处"


@pytest.fixture(autouse=True)
async def _writer_listed(db_session: AsyncSession) -> None:
    await add_writer(db_session, WRITER)


@pytest.fixture
async def writer(postgres_url: str) -> AsyncIterator[httpx.AsyncClient]:
    async with admin_client(postgres_url, sub=WRITER, open_writing=True) as client:
        yield client


async def _read(client: httpx.AsyncClient, post_id: uuid.UUID) -> dict[str, Any]:
    response = await client.get(f"{_POSTS}/{post_id}")
    assert response.status_code == 200, response.text
    body: dict[str, Any] = response.json()
    return body


async def _save(
    client: httpx.AsyncClient, post_id: uuid.UUID, version: int = 3, **edits: object
) -> httpx.Response:
    return await client.put(f"{_POSTS}/{post_id}", json={"version": version, **_SAME, **edits})


async def _submitted(client: httpx.AsyncClient, post_id: uuid.UUID) -> dict[str, Any]:
    """Submit the post; what its writer then reads."""
    response = await _send(client, "submit", post_id)
    assert response.status_code == 200, response.text
    assert response.json()["review"]["state"] == "pending"
    return await _read(client, post_id)


# A stale version gets the same answer: reloading would not make the post editable.
@pytest.mark.parametrize("version", [3, 2])
@pytest.mark.parametrize("edit", [{"title": "改过"}, {"tags": ["新"]}, {"language": "en"}])
async def test_等待审核时不能改__等待审核时保存(
    writer: httpx.AsyncClient, db_session: AsyncSession, edit: dict[str, object], version: int
) -> None:
    post_id = await _draft(db_session)
    before = await _submitted(writer, post_id)
    stored = await _rows(db_session)

    response = await _save(writer, post_id, version, **edit)

    _refused(response, 409, "under_review")
    assert await _read(writer, post_id) == before
    assert await _rows(db_session) == stored


@pytest.mark.parametrize("version", [3, 2])
async def test_等待审核时不能改__内容相同的保存照样成功(
    writer: httpx.AsyncClient, db_session: AsyncSession, version: int
) -> None:
    post_id = await _draft(db_session)
    before = await _submitted(writer, post_id)
    stored = await _rows(db_session)

    response = await _save(writer, post_id, version)

    assert response.status_code == 200, response.text
    assert response.json() == before
    assert await _rows(db_session) == stored


@pytest.mark.parametrize("version", [3, 2])
@pytest.mark.parametrize("action", ["discard", "delete"])
@pytest.mark.parametrize("kind", ["新文章", "已发布文章的修改"])
async def test_等待审核时不能改__放弃修改与删除(
    writer: httpx.AsyncClient, db_session: AsyncSession, kind: str, action: str, version: int
) -> None:
    if kind == "新文章":
        post_id = await _draft(db_session)
    else:
        post_id = await _published(db_session, title="改过")
    before = await _submitted(writer, post_id)
    stored = await _rows(db_session)

    response = await _send(writer, action, post_id, version)

    _refused(response, 409, "under_review")
    assert await _read(writer, post_id) == before
    assert await _rows(db_session) == stored


@pytest.mark.parametrize("action", ["save", "discard", "delete"])
async def test_等待审核时不能改__提交先到_同时到的改动被拒绝(
    writer: httpx.AsyncClient, db_session: AsyncSession, action: str
) -> None:
    if action == "delete":
        post_id = await _draft(db_session)
    else:
        post_id = await _published(db_session, title="改过")
    before = await _read(writer, post_id)
    change = (
        _save(writer, post_id, title="后写") if action == "save" else _send(writer, action, post_id)
    )

    submitted, changed = await overlapped(
        db_session, _send(writer, "submit", post_id), change, table="post_reviews"
    )

    assert submitted.status_code == 200, submitted.text
    _refused(changed, 409, "under_review")
    after = await _read(writer, post_id)
    assert after == submitted.json()
    assert after["review"]["state"] == "pending"
    assert after | {"review": None} == before


# The submission names the version its page shows: the one before the save, or the one after it.
@pytest.mark.parametrize("version", [3, 4])
async def test_等待审核时不能改__保存先到_提交的只会是新内容(
    writer: httpx.AsyncClient, db_session: AsyncSession, version: int
) -> None:
    post_id = await _draft(db_session)

    saved, submitted = await overlapped(
        db_session,
        _save(writer, post_id, title="后写"),
        _send(writer, "submit", post_id, version),
    )

    assert saved.status_code == 200, saved.text
    after = await _read(writer, post_id)
    assert (after["title"], after["version"]) == ("后写", 4)
    if version == 3:
        _refused(submitted, 409, "version_conflict")
        assert await _rows(db_session) == []
    else:
        assert submitted.status_code == 200, submitted.text
        assert submitted.json() == after
        (row,) = await _rows(db_session)
        assert (row["state"], row["version"]) == ("pending", 4)


async def test_等待审核时下线__下线成功并结束审核(
    writer: httpx.AsyncClient, db_session: AsyncSession
) -> None:
    post_id = await _published(db_session, title="改过")
    await _submitted(writer, post_id)

    response = await _send(writer, "unpublish", post_id)

    assert response.status_code == 200, response.text
    body = response.json()
    assert (body["status"], body["title"], body["review"]) == ("unpublished", "改过", None)
    assert await _read(writer, post_id) == body
    assert await _rows(db_session) == []
    assert (await writer.get(f"{_PUBLIC}/hello")).status_code == 404


async def test_等待审核时下线__草稿等待审核时下线(
    writer: httpx.AsyncClient, db_session: AsyncSession
) -> None:
    post_id = await _draft(db_session)
    before = await _submitted(writer, post_id)
    stored = await _rows(db_session)

    response = await _send(writer, "unpublish", post_id)

    _refused(response, 409, "not_published")
    assert await _read(writer, post_id) == before
    assert await _rows(db_session) == stored


async def test_等待审核时下线__版本不是最新的不下线也不结束审核(
    writer: httpx.AsyncClient, db_session: AsyncSession
) -> None:
    post_id = await _published(db_session, title="改过")
    before = await _submitted(writer, post_id)
    stored = await _rows(db_session)

    response = await _send(writer, "unpublish", post_id, 2)

    _refused(response, 409, "version_conflict")
    assert await _read(writer, post_id) == before
    assert await _rows(db_session) == stored


async def test_等待审核时下线__被退回后下线原因还在(
    writer: httpx.AsyncClient, db_session: AsyncSession
) -> None:
    post_id = await _published(db_session, title="改过")
    await _returned(db_session, post_id)
    stored = await _rows(db_session)

    response = await _send(writer, "unpublish", post_id)

    assert response.status_code == 200, response.text
    review = response.json()["review"]
    assert (review["state"], review["reason"]) == ("returned", _REASON)
    assert await _rows(db_session) == stored


async def test_等待审核时下线__下线后再公开(
    writer: httpx.AsyncClient, db_session: AsyncSession
) -> None:
    post_id = await _published(db_session)
    down = await _send(writer, "unpublish", post_id)

    published = await _send(writer, "publish", post_id, 4)
    after_publish = await _read(writer, post_id)
    submitted = await _send(writer, "submit", post_id, 4)

    assert down.status_code == 200, down.text
    _refused(published, 403, "review_required")
    assert after_publish == down.json()
    assert submitted.status_code == 200, submitted.text
    assert submitted.json()["review"]["state"] == "pending"
    assert (await writer.get(f"{_PUBLIC}/hello")).status_code == 404


# No route lets the site owner do this yet; whatever comes to must not leave a submission behind
# that could make the post public again.
@pytest.mark.parametrize("state", ["pending", "returned"])
async def test_等待审核时下线__经服务下线作者的文章也结束审核(
    writer: httpx.AsyncClient, db_session: AsyncSession, state: str
) -> None:
    post_id = await _published(db_session, title="改过")
    if state == "pending":
        await _submitted(writer, post_id)
    else:
        await _returned(db_session, post_id)
    service = AdminService(
        db_session, public_site_url=SITE, owner_id=WRITER, clock=lambda: datetime.now(UTC)
    )

    answer = await service.unpublish(post_id, 3)

    assert answer.status == "unpublished"
    kept = [(row["state"], row["reason"]) for row in await _rows(db_session)]
    if state == "pending":
        assert (answer.review, kept) == (None, [])
    else:
        assert answer.review and answer.review.reason == _REASON
        assert kept == [("returned", _REASON)]


@pytest.mark.parametrize("edits", [{"title": "改过"}, {}], ids=["有修改", "没有修改"])
async def test_退回并写原因__放弃修改时原因一并删除(
    writer: httpx.AsyncClient, db_session: AsyncSession, edits: dict[str, str]
) -> None:
    post_id = await _published(db_session, **edits)
    await _returned(db_session, post_id)

    response = await _send(writer, "discard", post_id)

    assert response.status_code == 200, response.text
    body = response.json()
    assert (body["title"], body["review"]) == ("标题", None)
    # with nothing to throw away, the version another device holds stays good
    assert body["version"] == (4 if edits else 3)
    assert await _read(writer, post_id) == body
    assert await _rows(db_session) == []


async def test_退回并写原因__删除文章时原因一并删除(
    writer: httpx.AsyncClient, db_session: AsyncSession
) -> None:
    post_id = await _draft(db_session)
    await _returned(db_session, post_id)

    deleted = await _send(writer, "delete", post_id)
    again = await _send(writer, "delete", post_id)

    assert (deleted.status_code, again.status_code) == (204, 204), deleted.text
    assert await _rows(db_session) == []


@pytest.mark.parametrize(
    ("action", "version", "code"),
    [("discard", 3, "not_published"), ("discard", 2, "version_conflict")]
    + [("delete", 2, "version_conflict")],
)
async def test_退回并写原因__没做成的放弃与删除不动原因(
    writer: httpx.AsyncClient, db_session: AsyncSession, action: str, version: int, code: str
) -> None:
    post_id = await _draft(db_session)
    await _returned(db_session, post_id)
    stored = await _rows(db_session)

    response = await _send(writer, action, post_id, version)

    _refused(response, 409, code)
    assert await _rows(db_session) == stored

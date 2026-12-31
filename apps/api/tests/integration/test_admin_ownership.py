"""Every writer, the site owner included, reaches only their own posts."""

from __future__ import annotations

import uuid

import httpx
import pytest
from sqlalchemy.ext.asyncio import AsyncSession

from app.content.models import Post, PostWorkingCopy
from tests.integration.admin_client import AUTHOR, WRITER, WRITER_B, add_writer, admin_client

_POSTS = "/api/v1/admin/posts"
_TAGS = "/api/v1/admin/tags"
_CONTENT = {"title": "别人的标题", "summary": "摘要", "bodyMarkdown": "正文"}


async def _create(client: httpx.AsyncClient, slug: str, **content: object) -> str:
    post_id = str(uuid.uuid4())
    payload = {"id": post_id, "slug": slug, **_CONTENT, **content}
    response = await client.post(_POSTS, json=payload)
    assert response.status_code == 201, response.text
    return post_id


async def _publish(client: httpx.AsyncClient, post_id: str, version: int = 1) -> None:
    response = await client.post(f"{_POSTS}/{post_id}/publish", json={"version": version})
    assert response.status_code == 200, response.text


async def _delete(client: httpx.AsyncClient, post_id: str, version: int = 1) -> httpx.Response:
    return await client.post(f"{_POSTS}/{post_id}/delete", json={"version": version})


async def test_文章管理列表__只列自己的(postgres_url: str, db_session: AsyncSession) -> None:
    await add_writer(db_session, WRITER)
    async with (
        admin_client(postgres_url) as owner,
        admin_client(postgres_url, sub=WRITER) as writer,
    ):
        owners = {await _create(owner, "a"), await _create(owner, "b")}
        writers = {await _create(writer, "c")}
        owner_list = (await owner.get(_POSTS)).json()
        writer_list = (await writer.get(_POSTS)).json()

    assert (owner_list["total"], writer_list["total"]) == (2, 1)
    assert {item["id"] for item in owner_list["items"]} == owners
    assert {item["id"] for item in writer_list["items"]} == writers


@pytest.mark.parametrize("state", ["draft", "published", "deleted"])
@pytest.mark.parametrize("actor", [WRITER_B, AUTHOR], ids=["another_writer", "owner"])
async def test_别人的文章按不存在处理__用别人的编号新建(
    postgres_url: str, db_session: AsyncSession, actor: str, state: str
) -> None:
    await add_writer(db_session, WRITER)
    await add_writer(db_session, WRITER_B)
    async with admin_client(postgres_url, sub=WRITER) as writer:
        post_id = await _create(writer, "theirs")
        if state == "published":
            await _publish(writer, post_id)
        if state == "deleted":
            assert (await _delete(writer, post_id)).status_code == 204
    before = await db_session.get_one(PostWorkingCopy, uuid.UUID(post_id))
    stored = (before.title, before.body_markdown, before.version, before.user_id)
    await db_session.rollback()

    async with admin_client(postgres_url, sub=actor) as other:
        response = await other.post(_POSTS, json={"id": post_id, "title": "抢占"})
        listed = (await other.get(_POSTS)).json()

    assert response.status_code == 409, response.text
    assert response.json()["code"] == "id_in_use"
    assert "别人的标题" not in response.text
    assert listed["total"] == 0
    after = await db_session.get_one(PostWorkingCopy, uuid.UUID(post_id))
    assert (after.title, after.body_markdown, after.version, after.user_id) == stored


async def test_标签建议只来自自己的文章__各看各的(
    postgres_url: str, db_session: AsyncSession
) -> None:
    await add_writer(db_session, WRITER)
    async with (
        admin_client(postgres_url) as owner,
        admin_client(postgres_url, sub=WRITER) as writer,
    ):
        await _publish(owner, await _create(owner, "a", tags=["后端"]))
        await _create(writer, "b", tags=["摄影"])
        owner_tags = (await owner.get(_TAGS)).json()
        writer_tags = (await writer.get(_TAGS)).json()

    assert owner_tags == {"items": ["后端"]}
    assert writer_tags == {"items": ["摄影"]}


async def test_标签建议只来自自己的文章__还没写过(
    postgres_url: str, db_session: AsyncSession
) -> None:
    await add_writer(db_session, WRITER)
    async with admin_client(postgres_url) as owner:
        await _create(owner, "a", tags=["后端"])
    async with admin_client(postgres_url, sub=WRITER) as writer:
        response = await writer.get(_TAGS)

    assert response.json() == {"items": []}


async def _attempt(client: httpx.AsyncClient, operation: str, post_id: str) -> httpx.Response:
    # the version the post really has, so that only ownership can refuse
    version = 2 if operation == "delete" else 3
    url = f"{_POSTS}/{post_id}"
    if operation == "get":
        return await client.get(url)
    if operation == "save":
        content = {"slug": "mine", "title": "抢改", "summary": "改", "bodyMarkdown": "改"}
        return await client.put(url, json={"version": version, **content})
    return await client.post(f"{url}/{operation}", json={"version": version})


@pytest.mark.parametrize("operation", ["get", "save", "publish", "unpublish", "discard", "delete"])
@pytest.mark.parametrize("actor", [WRITER_B, AUTHOR], ids=["another_writer", "owner"])
async def test_别人的文章按不存在处理__读和改别人的草稿(
    postgres_url: str, db_session: AsyncSession, actor: str, operation: str
) -> None:
    await add_writer(db_session, WRITER)
    await add_writer(db_session, WRITER_B)
    async with admin_client(postgres_url, sub=WRITER) as writer:
        if operation == "delete":
            # only a draft never published can be deleted
            slug, version = "draft-only", 1
            post_id = await _create(writer, slug)
        else:
            # published, then edited: there is something to publish, discard or take down
            slug, version = "theirs", 2
            post_id = await _create(writer, slug)
            await _publish(writer, post_id)
        content = {**_CONTENT, "slug": slug, "title": "未发布的修改"}
        saved = await writer.put(f"{_POSTS}/{post_id}", json={"version": version, **content})
        assert saved.status_code == 200, saved.text
        before = (await writer.get(f"{_POSTS}/{post_id}")).json()
        assert before["version"] == version + 1

    async with admin_client(postgres_url, sub=actor) as other:
        refused = await _attempt(other, operation, post_id)
        missing = await _attempt(other, operation, str(uuid.uuid4()))

    async with admin_client(postgres_url, sub=WRITER) as writer:
        after = (await writer.get(f"{_POSTS}/{post_id}")).json()

    assert missing.status_code == 404, missing.text
    assert (refused.status_code, refused.json()) == (missing.status_code, missing.json())
    assert after == before


async def test_别人的文章按不存在处理__发布写入归属(
    postgres_url: str, db_session: AsyncSession
) -> None:
    await add_writer(db_session, WRITER)
    async with (
        admin_client(postgres_url) as owner,
        admin_client(postgres_url, sub=WRITER) as writer,
    ):
        owners, writers = await _create(owner, "a"), await _create(writer, "b")
        await _publish(owner, owners)
        await _publish(writer, writers)

    assert (await db_session.get_one(Post, uuid.UUID(writers))).user_id == WRITER
    assert (await db_session.get_one(Post, uuid.UUID(owners))).user_id is None


async def test_别人的文章按不存在处理__删掉的草稿仍归原作者(
    postgres_url: str, db_session: AsyncSession
) -> None:
    await add_writer(db_session, WRITER)
    async with (
        admin_client(postgres_url) as owner,
        admin_client(postgres_url, sub=WRITER) as writer,
    ):
        post_id = await _create(writer, "a")
        assert (await _delete(writer, post_id)).status_code == 204
        # deleting again succeeds for the writer alone
        again = await _delete(writer, post_id)
        refused = await _delete(owner, post_id)

    assert (again.status_code, refused.status_code) == (204, 404)
    assert (await db_session.get_one(PostWorkingCopy, uuid.UUID(post_id))).user_id == WRITER

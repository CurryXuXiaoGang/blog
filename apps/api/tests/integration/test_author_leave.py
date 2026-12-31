"""Leaving: what a writer wrote goes, the page address stays taken, the owner's stays as it was.

Real PostgreSQL; the bucket is moto's, behind an endpoint that does not resolve.
"""

from __future__ import annotations

import uuid
from collections.abc import AsyncIterator, Iterator
from datetime import UTC, datetime
from typing import Any

import boto3
import httpx
import pytest
from fastapi import FastAPI
from moto import mock_aws
from sqlalchemy import Table, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.content.author_data import repositories, service
from app.content.author_data.models import RetiredHandle
from app.content.authors.models import AuthorProfile
from app.content.media.models import Media
from app.content.models import Post, PostWorkingCopy
from app.core.db.base import Base
from tests.image_samples import png
from tests.integration.admin_client import (
    AUTHOR,
    WRITER,
    WRITER_B,
    add_writer,
    admin_client,
    build_app,
    same_app_client,
)
from tests.integration.posts_factory import make_post, make_profile

ENDPOINT = "http://s3.invalid"
BUCKET = "curryxu-media-test"
_ADMIN = "/api/v1/admin"
_LEAVE = f"{_ADMIN}/my-data/leave"
_DELETE_ALL = {"keepPublished": False, "confirm": True}
_AT = datetime(2026, 12, 1, tzinfo=UTC)
_PEN_NAME = "林一笔名"
_BIO = "林一的简介"
_BODY = "林一的正文"
_HELD = "已删除"
_OWNED = {"posts", "post_working_copies", "media", "author_profiles", "authors"}

Rows = dict[str, list[dict[str, Any]]]


@pytest.fixture
def bucket() -> Iterator[Any]:
    with mock_aws():
        yield boto3.session.Session().client(
            "s3", region_name="ap-southeast-1", endpoint_url=ENDPOINT
        )


@pytest.fixture
def app(postgres_url: str, bucket: Any) -> FastAPI:
    return build_app(
        postgres_url,
        media_bucket=BUCKET,
        s3_endpoint_url=ENDPOINT,
        author_profiles_enabled=True,
    )


@pytest.fixture
async def writer(app: FastAPI, postgres_url: str) -> AsyncIterator[httpx.AsyncClient]:
    async with admin_client(postgres_url, app=app, sub=WRITER) as client:
        yield client


async def _rows(session: AsyncSession) -> Rows:
    """Every row of every table, every column, as stored now."""
    found = {}
    for table in Base.metadata.sorted_tables:
        result = await session.execute(select(table).order_by(*table.primary_key.columns))
        found[table.name] = [dict(row) for row in result.mappings()]
    await session.rollback()
    return found


def _owned_tables() -> list[Table]:
    tables = [table for table in Base.metadata.sorted_tables if "user_id" in table.c]
    # so that finding nothing cannot pass, and a new table is looked at when it arrives
    assert {table.name for table in tables} == _OWNED
    return tables


def _of(rows: Rows, user_id: str | None) -> Rows:
    return {
        table.name: [row for row in rows[table.name] if row["user_id"] == user_id]
        for table in _owned_tables()
    }


def _copy(owner: str | None, **values: Any) -> PostWorkingCopy:
    return PostWorkingCopy(
        user_id=owner,
        slug="kept-address",
        title="标题",
        summary="摘要",
        body_markdown="正文",
        tags=["标签"],
        language="en",
        version=2,
        **values,
    )


def _image(owner: str | None, **values: Any) -> Media:
    return Media(
        id=uuid.uuid4(), ext="png", width=4, height=3, size_bytes=10, user_id=owner, **values
    )


async def _seed_others(session: AsyncSession) -> None:
    """The owner and a second writer, with something in every table that has an owner."""
    for owner, handle in ((None, "curry"), (WRITER_B, "yi")):
        await make_profile(session, handle, handle, user_id=owner, bio="简介")
        for slug, status in ((f"{handle}-live", "published"), (f"{handle}-off", "unpublished")):
            await make_post(
                session,
                slug,
                status=status,
                published_at=_AT,
                body="正文",
                tags=["标签"],
                language="en",
                user_id=owner,
            )
        session.add_all(
            [
                _copy(owner),
                _copy(owner, deleted_at=_AT),
                _image(owner),
                _image(owner, deleted_at=_AT),
            ]
        )
    await session.commit()
    await add_writer(session, WRITER_B)


async def _seed_writer(session: AsyncSession) -> None:
    await make_profile(session, "linyi", _PEN_NAME, user_id=WRITER, bio=_BIO)
    await add_writer(session, WRITER)


async def _create(client: httpx.AsyncClient, slug: str, body: str) -> str:
    post_id = str(uuid.uuid4())
    content = {
        "id": post_id,
        "slug": slug,
        "title": f"林一的标题 {slug}",
        "summary": "林一的摘要",
        "bodyMarkdown": body,
        "tags": ["林一的标签"],
        "language": "en",
    }
    response = await client.post(f"{_ADMIN}/posts", json=content)
    assert response.status_code == 201, response.text
    return post_id


async def _upload(client: httpx.AsyncClient) -> dict[str, Any]:
    response = await client.put(
        f"{_ADMIN}/media/{uuid.uuid4()}",
        content=png(4, 3),
        headers={"Content-Type": "application/octet-stream"},
    )
    assert response.status_code == 201, response.text
    image: dict[str, Any] = response.json()
    return image


async def _published_with_image(client: httpx.AsyncClient) -> str:
    """A published post at /posts/hello/ with a picture; returns the picture's address."""
    image = await _upload(client)
    url: str = image["url"]
    post_id = await _create(client, "hello", f"{_BODY} ![图]({url})")
    published = await client.post(f"{_ADMIN}/posts/{post_id}/publish", json={"version": 1})
    assert published.status_code == 200, published.text
    return url


async def _leave(client: httpx.AsyncClient) -> None:
    response = await client.post(_LEAVE, json=_DELETE_ALL)
    assert (response.status_code, response.content) == (204, b""), response.text


async def test_删除全部内容__删除后(
    app: FastAPI, writer: httpx.AsyncClient, db_session: AsyncSession
) -> None:
    await _seed_others(db_session)
    await _seed_writer(db_session)
    url = await _published_with_image(writer)
    public = ["/api/v1/posts/hello", f"/api/v1{url}", "/api/v1/authors/linyi"]

    async with same_app_client(app, sub=None) as reader:
        assert [(await reader.get(path)).status_code for path in public] == [200, 200, 200]
        assert "hello" in (await reader.get("/api/v1/feed.xml")).text
        assert (await reader.get("/api/v1/search", params={"q": _BODY})).json()["total"] == 1

        await _leave(writer)

        assert [(await reader.get(path)).status_code for path in public] == [404, 404, 404]
        assert "hello" not in (await reader.get("/api/v1/feed.xml")).text
        assert (await reader.get("/api/v1/search", params={"q": _BODY})).json()["total"] == 0

    rows = await _rows(db_session)
    _owned_tables()
    stored = repr(rows)
    for secret in (WRITER, "林一"):
        assert secret not in stored
    assert [row["handle"] for row in rows["retired_handles"]] == ["linyi"]


async def test_删除全部内容__归属写删除标记而不是置空(
    app: FastAPI, writer: httpx.AsyncClient, db_session: AsyncSession
) -> None:
    await _seed_others(db_session)
    await _seed_writer(db_session)
    await _published_with_image(writer)
    # both deleted before leaving, the image still restorable
    draft = await _create(writer, "draft", _BODY)
    deleted = await writer.post(f"{_ADMIN}/posts/{draft}/delete", json={"version": 1})
    image = await _upload(writer)
    removed = await writer.post(f"{_ADMIN}/media/{image['id']}/delete")
    assert (deleted.status_code, removed.status_code) == (204, 204)
    before = _of(await _rows(db_session), WRITER)

    await _leave(writer)

    rows = await _rows(db_session)
    for name in ("posts", "post_working_copies", "media"):
        now = {row["id"]: row for row in rows[name]}
        assert before[name], name
        for old in before[name]:
            assert now[old["id"]]["user_id"] == "removed", name
            if name != "posts":
                assert now[old["id"]]["deleted_at"] is not None, name
                # one deleted earlier keeps the time it was deleted
                if old["deleted_at"]:
                    assert now[old["id"]]["deleted_at"] == old["deleted_at"], name
    assert rows["authors"] == [row for row in rows["authors"] if row["user_id"] == WRITER_B]
    async with same_app_client(app, sub=AUTHOR) as owner:
        posts = await owner.get(f"{_ADMIN}/posts", params={"page_size": 50})
        images = await owner.get(f"{_ADMIN}/media", params={"page_size": 50})
        restored = await owner.post(f"{_ADMIN}/media/{image['id']}/restore")
    gone = {str(row["id"]) for name in ("post_working_copies", "media") for row in before[name]}
    listed = {item["id"] for answer in (posts, images) for item in answer.json()["items"]}
    assert listed and not listed & gone
    assert restored.status_code == 404


async def test_删除全部内容__标题摘要占位(
    writer: httpx.AsyncClient, db_session: AsyncSession
) -> None:
    await _seed_writer(db_session)
    await _published_with_image(writer)

    await _leave(writer)

    (post,) = (await _rows(db_session))["posts"]
    assert (post["title"], post["summary"]) == (_HELD, _HELD)


async def test_删除全部内容__地址不复用(
    app: FastAPI, writer: httpx.AsyncClient, db_session: AsyncSession
) -> None:
    await _seed_writer(db_session)
    await _published_with_image(writer)
    await _leave(writer)

    async with same_app_client(app, sub=AUTHOR) as owner:
        post_id = await _create(owner, "hello", "站长的新文章")
        response = await owner.post(f"{_ADMIN}/posts/{post_id}/publish", json={"version": 1})

    assert response.status_code == 400, response.text
    assert response.json()["code"] == "slug_taken"


async def test_删除全部内容__只留列出的字段(
    writer: httpx.AsyncClient, db_session: AsyncSession
) -> None:
    await _seed_writer(db_session)
    await _published_with_image(writer)
    await _create(writer, "draft", _BODY)
    # written by hand, without a publication time: the row may not stay without one
    never = await make_post(
        db_session, "never", status="draft", published_at=None, tags=["签"], user_id=WRITER
    )
    never_id, never_created = never.id, never.created_at

    await _leave(writer)

    rows = await _rows(db_session)
    for copy in rows["post_working_copies"]:
        assert [copy[f] for f in ("slug", "title", "summary", "body_markdown")] == [""] * 4
        assert (copy["tags"], copy["language"]) == ([], "zh")
    for post in rows["posts"]:
        assert (post["title"], post["summary"], post["body_markdown"]) == (_HELD, _HELD, "")
        assert (post["tags"], post["tag_keys"], post["language"]) == ([], [], "zh")
        assert post["status"] == "unpublished" and post["published_at"] is not None
    assert {row["id"]: row for row in rows["posts"]}[never_id]["published_at"] == never_created
    # the image keeps what was listed; its object is moved later
    (image,) = rows["media"]
    assert image["object_removed_at"] is None
    assert not [row for row in rows["author_profiles"] if row["handle"] == "linyi"]


async def test_退出写作__失败与站长_数据库出错时什么都不变(
    writer: httpx.AsyncClient, db_session: AsyncSession, monkeypatch: pytest.MonkeyPatch
) -> None:
    await _seed_others(db_session)
    await _seed_writer(db_session)
    await _published_with_image(writer)
    before = await _rows(db_session)
    real = repositories.delete_member

    async def _fail(session: AsyncSession, user_id: str) -> None:
        await real(session, user_id)  # the last statement ran, and nothing is committed
        raise RuntimeError("database gone")

    monkeypatch.setattr(repositories, "delete_member", _fail)

    response = await writer.post(_LEAVE, json=_DELETE_ALL)

    assert response.status_code == 500
    assert await _rows(db_session) == before


async def test_退出写作__失败与站长_站长不能退出(
    app: FastAPI, writer: httpx.AsyncClient, db_session: AsyncSession
) -> None:
    await _seed_others(db_session)
    before = await _rows(db_session)

    async with same_app_client(app, sub=AUTHOR) as owner:
        response = await owner.post(_LEAVE, json=_DELETE_ALL)

    assert (response.status_code, response.json()["code"]) == (409, "owner_cannot_leave")
    assert await _rows(db_session) == before


@pytest.mark.parametrize(
    "content",
    [
        {"keepPublished": False},
        {"keepPublished": False, "confirm": False},
        {"confirm": True},
        {"keepPublished": False, "confirm": True, "userId": WRITER_B},
    ],
)
async def test_退出写作__确认与取消_没有确认就拒绝(
    writer: httpx.AsyncClient, db_session: AsyncSession, content: dict[str, object]
) -> None:
    await _seed_writer(db_session)
    before = await _rows(db_session)

    response = await writer.post(_LEAVE, json=content)

    assert response.status_code == 400, response.text
    assert await _rows(db_session) == before


async def test_站长的内容不受退出与注销影响__退出(
    writer: httpx.AsyncClient, db_session: AsyncSession
) -> None:
    await _seed_others(db_session)
    await _seed_writer(db_session)
    await _published_with_image(writer)
    before = await _rows(db_session)
    owner, other = _of(before, None), _of(before, WRITER_B)
    assert all(owner[name] for name in _OWNED - {"authors"})  # the owner is never listed
    assert all(other[name] for name in _OWNED)

    await _leave(writer)

    after = await _rows(db_session)
    assert _of(after, None) == owner
    assert _of(after, WRITER_B) == other


@pytest.mark.parametrize("user_id", ["", "removed", "departed"])
async def test_站长的内容不受退出与注销影响__账号编号为空(
    db_session: AsyncSession, user_id: str
) -> None:
    await _seed_others(db_session)
    # rows of authors who already left must not be taken for an account either
    db_session.add_all([_copy("removed"), _image("departed")])
    await db_session.commit()
    before = await _rows(db_session)

    with pytest.raises(ValueError, match="account"):
        await service.remove_author(db_session, user_id, keep_published=False)
    await db_session.commit()

    assert await _rows(db_session) == before


async def test_保留并匿名__尚未支持时不删任何东西(db_session: AsyncSession) -> None:
    await _seed_others(db_session)
    before = await _rows(db_session)

    with pytest.raises(NotImplementedError):
        await service.remove_author(db_session, WRITER_B, keep_published=True)
    await db_session.commit()

    assert await _rows(db_session) == before


async def test_退出后只保留主页地址__保留地址(
    app: FastAPI, writer: httpx.AsyncClient, db_session: AsyncSession
) -> None:
    await _seed_writer(db_session)

    await _leave(writer)

    async with same_app_client(app, sub=None) as reader:
        assert (await reader.get("/api/v1/authors/linyi")).status_code == 404
    rows = await _rows(db_session)
    (kept,) = rows["retired_handles"]
    assert set(kept) == {"handle", "created_at", "updated_at"} and kept["handle"] == "linyi"
    assert rows["author_profiles"] == [] and rows["authors"] == []


async def test_退出后只保留主页地址__地址判定为不可用(
    writer: httpx.AsyncClient, db_session: AsyncSession
) -> None:
    await _seed_writer(db_session)

    await _leave(writer)

    assert await repositories.is_handle_retired(db_session, "linyi") is True
    assert await repositories.is_handle_retired(db_session, "other") is False


async def test_退出后只保留主页地址__重复处理不报错(db_session: AsyncSession) -> None:
    await _seed_writer(db_session)

    for _ in range(2):
        await service.remove_author(db_session, WRITER, keep_published=False)
        await db_session.commit()
    await repositories.retire_handle(db_session, "linyi")
    await db_session.commit()

    count = await db_session.scalar(select(func.count()).select_from(RetiredHandle))
    assert count == 1


async def test_退出后只保留主页地址__资料改名不再改动停用的更新时间(
    writer: httpx.AsyncClient, db_session: AsyncSession
) -> None:
    await _seed_writer(db_session)
    query = select(AuthorProfile.updated_at).where(AuthorProfile.handle == "linyi")
    before = await db_session.scalar(query)
    await db_session.rollback()

    response = await writer.put(f"{_ADMIN}/profile", json={"name": "新笔名", "bio": ""})

    assert response.status_code == 200, response.text
    assert await db_session.scalar(query) == before


async def test_删除全部内容__调用方提交前什么都没写入(db_session: AsyncSession) -> None:
    await _seed_others(db_session)
    before = await _rows(db_session)

    await service.remove_author(db_session, WRITER_B, keep_published=False)
    await db_session.rollback()

    assert await _rows(db_session) == before
    assert await db_session.scalar(select(func.count()).select_from(Post)) == 4

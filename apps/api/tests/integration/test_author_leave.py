"""Leaving: what a writer wrote goes, an address readers saw stays taken, the owner's stays.

Real PostgreSQL; the bucket is moto's, behind an endpoint that does not resolve.
"""

from __future__ import annotations

import asyncio
import logging
import uuid
from collections.abc import AsyncIterator, Awaitable, Callable, Iterator
from datetime import UTC, datetime, timedelta
from typing import Any
from xml.etree import ElementTree

import boto3
import httpx
import pytest
from fastapi import FastAPI
from moto import mock_aws
from sqlalchemy import func, select, text, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.content.admin_schemas import CreateInput
from app.content.admin_service import AdminService
from app.content.author_data import repositories, service
from app.content.author_data.models import RetiredHandle
from app.content.authors.models import AuthorProfile
from app.content.follows.models import AuthorFollow
from app.content.interactions.models import PostFavorite, PostLike, PostViewCount
from app.content.media.models import Media
from app.content.models import Post, PostWorkingCopy
from app.core.db.base import Base
from app.core.errors import ForbiddenError
from app.core.quota import day_start
from app.core.readers.models import Reader
from app.core.storage import StorageUnavailable
from app.core.writers import stop_writing
from tests.auth_keys import sign
from tests.image_samples import png
from tests.integration.admin_client import (
    AUTHOR,
    KEY,
    SITE,
    WRITER,
    WRITER_B,
    add_writer,
    admin_client,
    build_app,
    publish_as_owner_approved,
    same_app_client,
    token,
)
from tests.integration.author_content import (
    AT,
    BIO,
    OWNED,
    PEN_NAME,
    SITE_OWNED,
    add_reviews,
    age_times,
    assert_address_free,
    image_row,
    owned_tables,
    rows_of,
    seed_others,
    seed_writer,
    stored_rows,
    stored_times,
    take_deletion_markers,
    view_counts_of,
    working_copy,
)
from tests.integration.overlap import overlapped
from tests.integration.posts_factory import make_post, make_profile
from tests.integration.reader_client import OTHER_READER, reader_token

ENDPOINT = "http://s3.invalid"
BUCKET = "curryxu-media-test"
_ADMIN = "/api/v1/admin"
_LEAVE = f"{_ADMIN}/my-data/leave"
_DELETE_ALL = {"keepPublished": False, "confirm": True}
_BODY = "林一的正文"
_HELD = "已删除"


@pytest.fixture
def bucket() -> Iterator[Any]:
    with mock_aws():
        client = boto3.session.Session().client(
            "s3", region_name="ap-southeast-1", endpoint_url=ENDPOINT
        )
        client.create_bucket(
            Bucket=BUCKET, CreateBucketConfiguration={"LocationConstraint": "ap-southeast-1"}
        )
        yield client


@pytest.fixture
def app(postgres_url: str, bucket: Any) -> FastAPI:
    return build_app(
        postgres_url,
        media_bucket=BUCKET,
        s3_endpoint_url=ENDPOINT,
        open_writing=True,
    )


@pytest.fixture
async def writer(app: FastAPI, postgres_url: str) -> AsyncIterator[httpx.AsyncClient]:
    async with admin_client(postgres_url, app=app, sub=WRITER) as client:
        yield client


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


async def _published_with_image(app: FastAPI, client: httpx.AsyncClient) -> str:
    """A published post at /posts/hello/ with a picture; returns the picture's address."""
    image = await _upload(client)
    url: str = image["url"]
    post_id = await _create(client, "hello", f"{_BODY} ![图]({url})")
    await publish_as_owner_approved(app, client, post_id)
    return url


async def _leave(client: httpx.AsyncClient) -> None:
    response = await client.post(_LEAVE, json=_DELETE_ALL)
    assert (response.status_code, response.content) == (204, b""), response.text


_KEEP = {"keepPublished": True, "confirm": True}
_FORMER = {"name": "已注销的作者", "handle": None, "departed": True}


async def _keep(client: httpx.AsyncClient) -> None:
    response = await client.post(_LEAVE, json=_KEEP)
    assert (response.status_code, response.content) == (204, b""), response.text


async def _publish(app: FastAPI, client: httpx.AsyncClient, post_id: str) -> int:
    """Returns the version the next action has to name."""
    await publish_as_owner_approved(app, client, post_id)
    response = await client.get(f"{_ADMIN}/posts/{post_id}")
    assert response.status_code == 200, response.text
    version: int = response.json()["version"]
    return version


async def test_删除全部内容__删除后(
    app: FastAPI, writer: httpx.AsyncClient, db_session: AsyncSession
) -> None:
    await seed_others(db_session)
    await seed_writer(db_session)
    url = await _published_with_image(app, writer)
    await add_reviews(db_session, WRITER)
    public = ["/api/v1/posts/hello", f"/api/v1{url}", "/api/v1/authors/linyi"]

    async with same_app_client(app, sub=None) as reader:
        assert [(await reader.get(path)).status_code for path in public] == [200, 200, 200]
        assert "hello" in (await reader.get("/api/v1/feed.xml")).text
        assert (await reader.get("/api/v1/search", params={"q": _BODY})).json()["total"] == 1

        await _leave(writer)

        assert [(await reader.get(path)).status_code for path in public] == [404, 404, 404]
        assert "hello" not in (await reader.get("/api/v1/feed.xml")).text
        assert (await reader.get("/api/v1/search", params={"q": _BODY})).json()["total"] == 0

    rows = await stored_rows(db_session)
    owned_tables()
    stored = repr(rows)
    for secret in (WRITER, "林一"):
        assert secret not in stored
    assert [row["handle"] for row in rows["retired_handles"]] == ["linyi"]


async def test_删除全部内容__归属写删除标记而不是置空(
    app: FastAPI, writer: httpx.AsyncClient, db_session: AsyncSession
) -> None:
    await seed_others(db_session)
    await seed_writer(db_session)
    await _published_with_image(app, writer)
    # both deleted before leaving, the image still restorable
    draft = await _create(writer, "draft", _BODY)
    deleted = await writer.post(f"{_ADMIN}/posts/{draft}/delete", json={"version": 1})
    image = await _upload(writer)
    removed = await writer.post(f"{_ADMIN}/media/{image['id']}/delete")
    assert (deleted.status_code, removed.status_code) == (204, 204)
    before = rows_of(await stored_rows(db_session), WRITER)

    await _leave(writer)

    rows = await stored_rows(db_session)
    for name in ("posts", "post_working_copies", "media"):
        now = {row["id"]: row for row in rows[name]}
        assert before[name], name
        for old in before[name]:
            assert now[old["id"]]["user_id"] == "removed", name
            if name != "posts":
                assert now[old["id"]]["deleted_at"] is not None, name
                # one deleted earlier keeps the day it was deleted
                if old["deleted_at"]:
                    assert now[old["id"]]["deleted_at"] == day_start(old["deleted_at"]), name
    assert [row["user_id"] for row in rows["authors"]] == [WRITER_B]
    async with same_app_client(app, sub=AUTHOR) as owner:
        posts = await owner.get(f"{_ADMIN}/posts", params={"page_size": 50})
        images = await owner.get(f"{_ADMIN}/media", params={"page_size": 50})
        restored = await owner.post(f"{_ADMIN}/media/{image['id']}/restore")
    gone = {str(row["id"]) for name in ("post_working_copies", "media") for row in before[name]}
    listed = {item["id"] for answer in (posts, images) for item in answer.json()["items"]}
    assert listed and not listed & gone
    assert restored.status_code == 404


async def test_删除全部内容__标题摘要占位(
    app: FastAPI, writer: httpx.AsyncClient, db_session: AsyncSession
) -> None:
    await seed_writer(db_session)
    await _published_with_image(app, writer)

    await _leave(writer)

    (post,) = (await stored_rows(db_session))["posts"]
    assert (post["title"], post["summary"]) == (_HELD, _HELD)


async def test_删除全部内容__地址不复用(
    app: FastAPI, writer: httpx.AsyncClient, db_session: AsyncSession
) -> None:
    await seed_writer(db_session)
    await _published_with_image(app, writer)
    await _leave(writer)

    async with same_app_client(app, sub=AUTHOR) as owner:
        post_id = await _create(owner, "hello", "站长的新文章")
        response = await owner.post(f"{_ADMIN}/posts/{post_id}/publish", json={"version": 1})

    assert response.status_code == 400, response.text
    assert response.json()["code"] == "slug_taken"


async def test_删除全部内容__只留列出的字段(
    app: FastAPI, writer: httpx.AsyncClient, db_session: AsyncSession
) -> None:
    await seed_writer(db_session)
    await _published_with_image(app, writer)
    await _create(writer, "draft", _BODY)
    # written by hand, without a publication time: the row may not stay without one
    never = await make_post(
        db_session, "never", status="draft", published_at=None, tags=["签"], user_id=WRITER
    )
    never_id, never_created = never.id, never.created_at

    await _leave(writer)

    rows = await stored_rows(db_session)
    for copy in rows["post_working_copies"]:
        assert [copy[f] for f in ("slug", "title", "summary", "body_markdown")] == [""] * 4
        assert (copy["tags"], copy["language"]) == ([], "zh")
    for post in rows["posts"]:
        assert (post["title"], post["summary"], post["body_markdown"]) == (_HELD, _HELD, "")
        assert (post["tags"], post["tag_keys"], post["language"]) == ([], [], "zh")
        assert post["status"] == "unpublished" and post["published_at"] is not None
    published = {row["id"]: row for row in rows["posts"]}[never_id]["published_at"]
    assert published == day_start(never_created)
    # the image keeps what was listed, and when its object was moved
    (image,) = rows["media"]
    assert image["object_removed_at"] is not None
    assert not [row for row in rows["author_profiles"] if row["handle"] == "linyi"]


async def test_退出写作__失败与站长_数据库出错时什么都不变(
    app: FastAPI,
    writer: httpx.AsyncClient,
    db_session: AsyncSession,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    await seed_others(db_session)
    await seed_writer(db_session)
    await _published_with_image(app, writer)
    await add_reviews(db_session, WRITER)
    before = await stored_rows(db_session)
    real = repositories.delete_member

    async def _fail(session: AsyncSession, user_id: str) -> None:
        await real(session, user_id)  # the last statement ran, and nothing is committed
        raise RuntimeError("database gone")

    monkeypatch.setattr(repositories, "delete_member", _fail)

    app.state.export_counts.take(WRITER, datetime.now(UTC))

    response = await writer.post(_LEAVE, json=_DELETE_ALL)

    assert response.status_code == 500
    assert await stored_rows(db_session) == before
    # nothing was committed, so the count stays
    assert WRITER in app.state.export_counts._counters


async def test_退出写作__失败与站长_站长不能退出(
    app: FastAPI, writer: httpx.AsyncClient, db_session: AsyncSession
) -> None:
    await seed_others(db_session)
    before = await stored_rows(db_session)

    async with same_app_client(app, sub=AUTHOR) as owner:
        response = await owner.post(_LEAVE, json=_DELETE_ALL)

    assert (response.status_code, response.json()["code"]) == (409, "owner_cannot_leave")
    assert await stored_rows(db_session) == before


@pytest.mark.parametrize(
    "content",
    [
        {"keepPublished": False},
        {"keepPublished": False, "confirm": False},
        {"keepPublished": False, "confirm": 1},
        {"keepPublished": False, "confirm": 1.0},
        {"confirm": True},
        {"keepPublished": False, "confirm": True, "userId": WRITER_B},
    ],
)
async def test_退出写作__确认与取消_没有确认就拒绝(
    writer: httpx.AsyncClient, db_session: AsyncSession, content: dict[str, object]
) -> None:
    await seed_writer(db_session)
    before = await stored_rows(db_session)

    response = await writer.post(_LEAVE, json=content)

    assert response.status_code == 400, response.text
    assert await stored_rows(db_session) == before


async def test_站长的内容不受退出与注销影响__退出(
    app: FastAPI, writer: httpx.AsyncClient, db_session: AsyncSession
) -> None:
    await seed_others(db_session)
    await seed_writer(db_session)
    await _published_with_image(app, writer)
    before = await stored_rows(db_session)
    owner, other = rows_of(before, None), rows_of(before, WRITER_B)
    assert all(owner[name] for name in SITE_OWNED)
    assert all(other[name] for name in OWNED)

    counts = view_counts_of(before, owner["posts"])
    assert counts and {row["version"] for row in owner["post_working_copies"]} == {2}

    await _leave(writer)

    after = await stored_rows(db_session)
    assert rows_of(after, None) == owner
    assert rows_of(after, WRITER_B) == other
    assert view_counts_of(after, owner["posts"]) == counts


@pytest.mark.parametrize("user_id", ["", "removed", "departed"])
async def test_站长的内容不受退出与注销影响__账号编号为空(
    db_session: AsyncSession, user_id: str
) -> None:
    await seed_others(db_session)
    # rows of authors who already left must not be taken for an account either
    db_session.add_all([working_copy("removed"), image_row("departed")])
    await db_session.commit()
    before = await stored_rows(db_session)

    with pytest.raises(ValueError, match="account"):
        await service.remove_author(db_session, user_id, keep_published=False)
    await db_session.commit()

    assert await stored_rows(db_session) == before


async def test_退出后只保留主页地址__保留地址(
    app: FastAPI, writer: httpx.AsyncClient, db_session: AsyncSession
) -> None:
    await seed_writer(db_session)
    await make_post(db_session, "mine", published_at=AT, user_id=WRITER)

    await _leave(writer)

    async with same_app_client(app, sub=None) as reader:
        assert (await reader.get("/api/v1/authors/linyi")).status_code == 404
    rows = await stored_rows(db_session)
    (kept,) = rows["retired_handles"]
    assert set(kept) == {"handle", "created_at", "updated_at"} and kept["handle"] == "linyi"
    assert rows["author_profiles"] == [] and rows["authors"] == []


async def test_退出后只保留主页地址__地址判定为不可用(
    writer: httpx.AsyncClient, db_session: AsyncSession
) -> None:
    await seed_writer(db_session)
    await make_post(db_session, "mine", published_at=AT, user_id=WRITER)

    await _leave(writer)

    assert await repositories.is_handle_retired(db_session, "linyi") is True
    assert await repositories.is_handle_retired(db_session, "other") is False


async def test_退出后只保留主页地址__重复处理不报错(db_session: AsyncSession) -> None:
    await seed_writer(db_session)
    await make_post(db_session, "mine", published_at=AT, user_id=WRITER)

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
    await seed_writer(db_session)
    query = select(AuthorProfile.updated_at).where(AuthorProfile.handle == "linyi")
    before = await db_session.scalar(query)
    await db_session.rollback()

    response = await writer.put(f"{_ADMIN}/profile", json={"name": "新笔名", "bio": ""})

    assert response.status_code == 200, response.text
    assert await db_session.scalar(query) == before


@pytest.mark.parametrize("way", [_leave, _keep], ids=["删除全部", "保留匿名"])
async def test_退出后只保留主页地址__从没公开过的地址(
    writer: httpx.AsyncClient,
    db_session: AsyncSession,
    way: Callable[[httpx.AsyncClient], Awaitable[None]],
) -> None:
    await seed_writer(db_session)
    await _create(writer, "draft", _BODY)
    await add_reviews(db_session, WRITER)  # sent in, and never approved

    await way(writer)

    await assert_address_free(db_session, "linyi")


@pytest.mark.parametrize("status", ["published", "unpublished"])
@pytest.mark.parametrize("way", [_leave, _keep], ids=["删除全部", "保留匿名"])
async def test_退出后只保留主页地址__公开过的地址(
    writer: httpx.AsyncClient,
    db_session: AsyncSession,
    way: Callable[[httpx.AsyncClient], Awaitable[None]],
    status: str,
) -> None:
    await seed_writer(db_session)
    await make_post(db_session, "mine", status=status, published_at=AT, user_id=WRITER)

    await way(writer)

    rows = await stored_rows(db_session)
    assert [row["handle"] for row in rows["retired_handles"]] == ["linyi"]
    assert rows["author_profiles"] == []


@pytest.mark.parametrize("state", ["等待", "被退回"])
@pytest.mark.parametrize("way", [_leave, _keep], ids=["删除全部", "保留匿名"])
async def test_退出与注销时删除没通过的资料__等待时退出(
    app: FastAPI,
    writer: httpx.AsyncClient,
    db_session: AsyncSession,
    way: Callable[[httpx.AsyncClient], Awaitable[None]],
    state: str,
) -> None:
    await seed_others(db_session)
    await seed_writer(db_session)
    await make_post(db_session, "mine", published_at=AT, user_id=WRITER)
    name, bio, reason = "林二笔名", "还没通过的简介", "不能冒充别人"
    saved = await writer.put(f"{_ADMIN}/profile", json={"name": name, "bio": bio})
    assert saved.status_code == 200, saved.text

    async with (
        same_app_client(app, sub=AUTHOR) as owner,
        same_app_client(app, sub=WRITER_B) as other,
    ):
        (item,) = (await owner.get(f"{_ADMIN}/profile-reviews")).json()["items"]
        reviews = f"{_ADMIN}/profile-reviews"
        read = {"profileId": item["profileId"], "seen": item["seen"]}
        if state == "被退回":
            body = read | {"reason": reason}
            assert (await owner.post(f"{reviews}/return", json=body)).status_code == 204

        await way(writer)
        approved = await owner.post(f"{reviews}/approve", json=read)
        stored = repr(await stored_rows(db_session))
        free = await other.put(f"{_ADMIN}/profile", json={"name": name, "bio": ""})

    assert (approved.status_code, approved.json()["code"]) == (409, "review_gone")
    for secret in (name, bio, reason):
        assert secret not in stored
    assert free.status_code == 200, free.text


@pytest.mark.parametrize("leave_first", [True, False], ids=["退出先到", "通过先到"])
async def test_退出与注销时删除没通过的资料__退出与通过同时到达(
    app: FastAPI, writer: httpx.AsyncClient, db_session: AsyncSession, leave_first: bool
) -> None:
    await seed_writer(db_session)
    await make_post(db_session, "mine", published_at=AT, user_id=WRITER)
    name = "林二笔名"
    saved = await writer.put(f"{_ADMIN}/profile", json={"name": name, "bio": ""})
    assert saved.status_code == 200, saved.text

    async with same_app_client(app, sub=AUTHOR) as owner:
        (item,) = (await owner.get(f"{_ADMIN}/profile-reviews")).json()["items"]
        read = {"profileId": item["profileId"], "seen": item["seen"]}
        requests = [
            writer.post(_LEAVE, json=_DELETE_ALL),
            owner.post(f"{_ADMIN}/profile-reviews/approve", json=read),
        ]
        if not leave_first:
            requests.reverse()
        answers = await overlapped(db_session, *requests, table="author_profiles")

    statuses = [answer.status_code for answer in answers]
    assert statuses == ([204, 409] if leave_first else [204, 204]), [a.text for a in answers]
    assert name not in repr(await stored_rows(db_session))


async def test_删除全部内容__调用方提交前什么都没写入(db_session: AsyncSession) -> None:
    await seed_others(db_session)
    before = await stored_rows(db_session)

    await service.remove_author(db_session, WRITER_B, keep_published=False)
    await db_session.rollback()

    assert await stored_rows(db_session) == before
    assert await db_session.scalar(select(func.count()).select_from(Post)) == 4


async def test_保留并匿名__保留后(
    app: FastAPI, writer: httpx.AsyncClient, db_session: AsyncSession
) -> None:
    await seed_others(db_session)
    await seed_writer(db_session)
    used, unused, only_in_edit = [await _upload(writer) for _ in range(3)]
    online = f"{_BODY} ![图]({used['url']})"
    kept = await _create(writer, "hello", online)
    version = await _publish(app, writer, kept)
    edit = {
        "version": version,
        "slug": "hello-edited",
        "title": "改过的标题",
        "summary": "改过的摘要",
        "bodyMarkdown": f"改过的正文 ![图]({only_in_edit['url']})",
        "tags": ["改过的标签"],
        "language": "zh",
    }
    saved = await writer.put(f"{_ADMIN}/posts/{kept}", json=edit)
    assert saved.status_code == 200, saved.text
    await _create(writer, "draft", "草稿正文")
    off = await _create(writer, "off", "下线正文")
    hidden = await writer.post(
        f"{_ADMIN}/posts/{off}/unpublish", json={"version": await _publish(app, writer, off)}
    )
    assert hidden.status_code == 200, hidden.text
    await add_reviews(db_session, WRITER)

    await _keep(writer)

    async with same_app_client(app, sub=None) as reader:
        post = await reader.get("/api/v1/posts/hello")
        image = await reader.get(f"/api/v1{used['url']}")
        gone = [
            (await reader.get(path)).status_code
            for path in (
                "/api/v1/posts/off",
                "/api/v1/posts/draft",
                f"/api/v1{unused['url']}",
                f"/api/v1{only_in_edit['url']}",
                "/api/v1/authors/linyi",
            )
        ]
    assert (post.status_code, image.status_code) == (200, 200), post.text
    assert post.json()["author"] == _FORMER
    assert (post.json()["title"], post.json()["summary"]) == ("林一的标题 hello", "林一的摘要")
    assert (post.json()["bodyMarkdown"], post.json()["tags"]) == (online, ["林一的标签"])
    assert gone == [404] * 5

    rows = await stored_rows(db_session)
    stored = repr(rows)
    for secret in (WRITER, PEN_NAME, BIO, "改过的", "草稿正文", "下线正文"):
        assert secret not in stored
    # asserts that the tables with a user_id are still the ones looked at here
    owned_tables()
    (public,) = [row for row in rows["posts"] if str(row["id"]) == kept]
    assert (public["user_id"], public["status"]) == ("departed", "published")
    (copy,) = [row for row in rows["post_working_copies"] if str(row["id"]) == kept]
    assert (copy["user_id"], copy["deleted_at"]) == ("departed", None)
    for column in ("title", "summary", "body_markdown", "tags", "language"):
        assert copy[column] == public[column], column
    assert copy["slug"] == "hello"
    images = {row["id"].hex: row for row in rows["media"]}
    used_id = used["url"].split("/")[-1].split("-")[0]
    assert (images[used_id]["user_id"], images[used_id]["deleted_at"]) == ("departed", None)
    async with same_app_client(app, sub=AUTHOR) as owner:
        listed = await owner.get(f"{_ADMIN}/posts", params={"page_size": 50})
    assert kept not in {item["id"] for item in listed.json()["items"]}


async def test_保留并匿名__匿名标记与删除标记不同且不置空(
    app: FastAPI, writer: httpx.AsyncClient, db_session: AsyncSession
) -> None:
    await seed_writer(db_session)
    await _published_with_image(app, writer)
    await _upload(writer)  # referred to by nothing
    draft = await _create(writer, "draft", _BODY)

    await _keep(writer)

    rows = await stored_rows(db_session)
    for name in ("posts", "post_working_copies", "media"):
        owners = {str(row["id"]): row["user_id"] for row in rows[name]}
        if name == "media":
            assert sorted(owners.values()) == ["departed", "removed"]
        elif name == "posts":
            assert list(owners.values()) == ["departed"]
        else:
            assert owners.pop(draft) == "removed"
            assert list(owners.values()) == ["departed"]


async def test_保留并匿名__完整地址引用的图片保留(
    app: FastAPI, writer: httpx.AsyncClient, db_session: AsyncSession
) -> None:
    await seed_writer(db_session)
    image = await _upload(writer)
    await _publish(app, writer, await _create(writer, "hello", f"![图]({SITE}{image['url']})"))

    await _keep(writer)

    async with same_app_client(app, sub=None) as reader:
        assert (await reader.get(f"/api/v1{image['url']}")).status_code == 200


async def test_保留并匿名__再次加入(
    app: FastAPI, writer: httpx.AsyncClient, db_session: AsyncSession
) -> None:
    await seed_writer(db_session)
    await _published_with_image(app, writer)
    await _keep(writer)
    await add_writer(db_session, WRITER)

    posts = await writer.get(f"{_ADMIN}/posts")
    images = await writer.get(f"{_ADMIN}/media")
    # leaving again does not reach what was left behind the first time
    await _leave(writer)

    assert (posts.json()["items"], images.json()["items"]) == ([], [])
    async with same_app_client(app, sub=None) as reader:
        assert (await reader.get("/api/v1/posts/hello")).json()["author"] == _FORMER


async def test_匿名文章的署名__更新时间不变(
    app: FastAPI, writer: httpx.AsyncClient, db_session: AsyncSession
) -> None:
    await seed_writer(db_session)
    await _published_with_image(app, writer)
    week_ago = datetime.now(UTC) - timedelta(days=7)
    await db_session.execute(update(Post).values(updated_at=week_ago))
    await db_session.commit()

    await _keep(writer)

    async with same_app_client(app, sub=None) as reader:
        shown = (await reader.get("/api/v1/posts/hello")).json()["updatedAt"]
    assert datetime.fromisoformat(shown) == week_ago


async def test_匿名文章的署名__各处署名(
    app: FastAPI, writer: httpx.AsyncClient, db_session: AsyncSession
) -> None:
    await seed_writer(db_session)
    await _published_with_image(app, writer)

    await _keep(writer)

    async with same_app_client(app, sub=None) as reader:
        listed = (await reader.get("/api/v1/posts")).json()["items"]
        detail = (await reader.get("/api/v1/posts/hello")).json()
        by_handle = (await reader.get("/api/v1/posts", params={"author": "linyi"})).json()
        feed = ElementTree.fromstring((await reader.get("/api/v1/feed.xml")).content)
    assert [item["author"] for item in listed] == [_FORMER]
    assert detail["author"] == _FORMER
    assert by_handle["total"] == 0
    atom = "{http://www.w3.org/2005/Atom}"
    names = [e.findtext(f"{atom}author/{atom}name") for e in feed.iter(f"{atom}entry")]
    assert names == ["已注销的作者 · Former author"]


async def test_匿名文章的署名__开关关闭时仍带署名(
    client: httpx.AsyncClient, db_session: AsyncSession
) -> None:
    await make_post(db_session, "left", published_at=AT, user_id="departed")
    await make_post(db_session, "own", published_at=AT)

    listed = (await client.get("/api/v1/posts")).json()["items"]

    assert {item["slug"]: item["author"] for item in listed} == {"left": _FORMER, "own": None}
    assert (await client.get("/api/v1/posts/left")).json()["author"] == _FORMER


async def test_站长的内容不受退出与注销影响__保留退出(
    app: FastAPI, writer: httpx.AsyncClient, db_session: AsyncSession
) -> None:
    await seed_others(db_session)
    await seed_writer(db_session)
    # the owner's picture, in use by the owner's post and also referred to by the leaving writer's
    picture = image_row(None)
    db_session.add(picture)
    await db_session.commit()
    address = f"/media/{picture.id.hex}.png"
    await make_post(db_session, "pictured", published_at=AT, body=f"![图]({address})")
    # written to the database: approval refuses a text with somebody else's picture
    hello = await make_post(
        db_session, "hello", published_at=AT, body=f"![图]({address})", user_id=WRITER
    )
    db_session.add(working_copy(WRITER, id=hello.id))
    await db_session.commit()
    before = await stored_rows(db_session)
    owner, other = rows_of(before, None), rows_of(before, WRITER_B)
    assert all(owner[name] for name in SITE_OWNED)

    counts = view_counts_of(before, owner["posts"])
    assert counts and {row["version"] for row in owner["post_working_copies"]} == {2}

    await _keep(writer)

    after = await stored_rows(db_session)
    assert rows_of(after, None) == owner
    assert rows_of(after, WRITER_B) == other
    assert view_counts_of(after, owner["posts"]) == counts


@pytest.mark.parametrize("keep", [False, True], ids=["删除", "保留"])
async def test_退出后只保留主页地址__保留的地址对不上任何记录的时间(
    app: FastAPI, writer: httpx.AsyncClient, db_session: AsyncSession, keep: bool
) -> None:
    await seed_writer(db_session)
    await _published_with_image(app, writer)
    await _upload(writer)  # referred to by nothing
    await _create(writer, "draft", _BODY)
    week_ago = datetime.now(UTC) - timedelta(days=7)
    for model in (Post, PostWorkingCopy, Media):
        await db_session.execute(update(model).values(created_at=week_ago, updated_at=week_ago))
    await db_session.commit()

    await (_keep if keep else _leave)(writer)

    rows = await stored_rows(db_session)
    (retired,) = rows["retired_handles"]
    month = retired["created_at"].astimezone(UTC)
    assert month == month.replace(day=1, hour=0, minute=0, second=0, microsecond=0)
    assert retired["updated_at"] == retired["created_at"]
    for name in ("posts", "post_working_copies", "media"):
        assert rows[name], name
        for row in rows[name]:
            # what readers still see keeps its times; everything else, to the day
            public = row["user_id"] == "departed" and name != "post_working_copies"
            kept = week_ago if public else day_start(week_ago)
            assert (row["created_at"], row["updated_at"]) == (kept, kept), name
            assert row.get("deleted_at") != retired["created_at"], name
    # the 30 days of a removed image count from the leaving, not from the month
    removed = [row["deleted_at"] for row in rows["media"] if row["user_id"] == "removed"]
    assert removed and all(at > week_ago for at in removed)


async def test_删除全部内容__只留列出的字段_版本归一且阅读量删除(
    app: FastAPI, writer: httpx.AsyncClient, db_session: AsyncSession
) -> None:
    await seed_writer(db_session)
    await _published_with_image(app, writer)
    await db_session.execute(update(PostWorkingCopy).values(version=5))
    post_id = await db_session.scalar(select(Post.id))
    db_session.add(PostViewCount(post_id=post_id, views=3))
    await db_session.commit()

    await _leave(writer)

    rows = await stored_rows(db_session)
    assert [row["version"] for row in rows["post_working_copies"]] == [1]
    assert rows["post_view_counts"] == []


async def test_保留并匿名__只有删除的文章清掉阅读量与版本(
    app: FastAPI, writer: httpx.AsyncClient, db_session: AsyncSession
) -> None:
    await seed_writer(db_session)
    await _published_with_image(app, writer)
    kept = await db_session.scalar(select(Post.id))
    off = await make_post(db_session, "off", status="unpublished", published_at=AT, user_id=WRITER)
    off_id = off.id
    db_session.add(working_copy(WRITER, id=off_id))
    db_session.add_all(
        [PostViewCount(post_id=kept, views=3), PostViewCount(post_id=off_id, views=4)]
    )
    await db_session.commit()

    await _keep(writer)

    rows = await stored_rows(db_session)
    assert [(row["post_id"], row["views"]) for row in rows["post_view_counts"]] == [(kept, 3)]
    versions = {row["id"]: row["version"] for row in rows["post_working_copies"]}
    assert versions[off_id] == 1


async def test_导出自己的内容__退出后不再按账号编号计次(
    app: FastAPI, writer: httpx.AsyncClient, db_session: AsyncSession
) -> None:
    await seed_writer(db_session)
    assert (await writer.get(f"{_ADMIN}/my-data/export")).status_code == 200
    assert WRITER in app.state.export_counts._counters

    await _leave(writer)

    assert WRITER not in app.state.export_counts._counters


async def test_作者退出写作时删除审核记录__退出后不再按账号编号记提交次数(
    app: FastAPI, writer: httpx.AsyncClient, db_session: AsyncSession
) -> None:
    await seed_writer(db_session)
    post_id = await _create(writer, "w", _BODY)
    sent = await writer.post(f"{_ADMIN}/posts/{post_id}/submit", json={"version": 1})
    assert sent.status_code == 200, sent.text
    assert WRITER in app.state.submit_rate._counters

    await _leave(writer)

    assert WRITER not in app.state.submit_rate._counters


@pytest.mark.parametrize(
    ("opened", "mfa", "code"),
    [(True, False, "not_started"), (False, False, "mfa_required"), (False, True, "not_author")],
    ids=["写作开着", "写作关着没有两步验证", "写作关着有两步验证"],
)
async def test_退出的回应丢了也认得出__已经退出的答复(
    app: FastAPI,
    writer: httpx.AsyncClient,
    db_session: AsyncSession,
    opened: bool,
    mfa: bool,
    code: str,
) -> None:
    """One who was stopped as well: 关闭时退出[被停写] in test_open_writing_access."""
    await seed_writer(db_session)
    app.state.settings.open_writing_enabled = opened
    writer.headers["Cookie"] = f"cx_access={token(sub=WRITER, mfa=mfa)}"
    before = await writer.get(f"{_ADMIN}/my-data")

    await _leave(writer)

    after = await writer.get(f"{_ADMIN}/my-data")
    assert before.status_code == 200, before.text
    assert (after.status_code, after.json()["code"]) == (403, code)


# -- a write under way while its writer leaves (design D7) --

# each write of an invited writer, and the table it writes; publishing is not theirs any more
_WRITES = {
    "create": "post_working_copies",
    "save": "post_working_copies",
    "unpublish": "posts",
    "discard": "post_working_copies",
    "delete_draft": "post_working_copies",
    "submit": "post_reviews",
    "withdraw": "post_reviews",
    "profile": "author_profiles",
    "upload": "media",
    "delete_image": "media",
    "restore_image": "media",
}


async def _prepared(
    app: FastAPI, client: httpx.AsyncClient, write: str
) -> Callable[[], Awaitable[httpx.Response]]:
    """What the write needs, made now; the call that then makes it."""
    post = f"{_ADMIN}/posts"
    content = {"slug": "w", "title": "题", "summary": "摘", "bodyMarkdown": _BODY}
    if write == "create":
        return lambda: client.post(post, json={"id": str(uuid.uuid4()), **content})
    if write == "profile":
        return lambda: client.put(f"{_ADMIN}/profile", json={"name": "新笔名", "bio": ""})
    if write == "upload":
        return lambda: client.put(
            f"{_ADMIN}/media/{uuid.uuid4()}",
            content=png(4, 3),
            headers={"Content-Type": "application/octet-stream"},
        )
    if write in ("delete_image", "restore_image"):
        image = f"{_ADMIN}/media/{(await _upload(client))['id']}"
        if write == "delete_image":
            return lambda: client.post(f"{image}/delete")
        assert (await client.post(f"{image}/delete")).status_code == 204
        return lambda: client.post(f"{image}/restore")
    post_id = await _create(client, "w", _BODY)
    one = f"{post}/{post_id}"
    if write == "save":
        return lambda: client.put(one, json={"version": 1, **content})
    if write == "delete_draft":
        return lambda: client.post(f"{one}/delete", json={"version": 1})
    if write in ("submit", "withdraw"):
        if write == "withdraw":
            assert (await client.post(f"{one}/submit", json={"version": 1})).status_code == 200
        return lambda: client.post(f"{one}/{write}", json={"version": 1})
    version = await _publish(app, client, post_id)
    if write == "discard":
        saved = await client.put(one, json={"version": version, **content, "title": "改"})
        version = saved.json()["version"]
    return lambda: client.post(f"{one}/{write}", json={"version": version})


async def _notify_deleted(client: httpx.AsyncClient) -> httpx.Response:
    """The login service's notice that the writer's account was deleted."""
    notice = sign(KEY, "admin", aud="blog-events", type="account.deleted", sub=WRITER, jti="e")
    return await client.post(
        "/api/v1/internal/account-events", headers={"Authorization": f"Bearer {notice}"}
    )


@pytest.mark.parametrize("notice", [False, True], ids=["退出", "注销"])
@pytest.mark.parametrize("write", _WRITES)
async def test_退出写作__退出时仍有写请求_写在前(
    app: FastAPI, writer: httpx.AsyncClient, db_session: AsyncSession, write: str, notice: bool
) -> None:
    await seed_writer(db_session)
    send = await _prepared(app, writer, write)
    going = _notify_deleted(writer) if notice else writer.post(_LEAVE, json=_DELETE_ALL)

    written, left = await overlapped(db_session, send(), going, table=_WRITES[write])

    # creating reads its row again after the commit, which leaving may have taken by then
    reread_lost = write == "create" and (written.status_code, written.json().get("code")) == (
        409,
        "id_in_use",
    )
    assert written.is_success or reread_lost, written.text
    assert left.status_code == 204, left.text
    rows = await stored_rows(db_session)
    assert take_deletion_markers(rows) == ([WRITER] if notice else [])
    assert WRITER not in repr(rows)


@pytest.mark.parametrize("notice", [False, True], ids=["退出", "注销"])
@pytest.mark.parametrize("write", _WRITES)
async def test_退出写作__退出时仍有写请求_退出在前(
    app: FastAPI, writer: httpx.AsyncClient, db_session: AsyncSession, write: str, notice: bool
) -> None:
    await seed_writer(db_session)
    send = await _prepared(app, writer, write)
    going = _notify_deleted(writer) if notice else writer.post(_LEAVE, json=_DELETE_ALL)

    # leaving is held at its last statement: everything is removed and nothing committed
    left, written = await overlapped(db_session, going, send(), table="authors")

    assert left.status_code == 204, left.text
    # a deleted account is not signed in any more (post-authoring); one that left still is
    refused = (401, "unauthenticated") if notice else (403, "not_author")
    assert (written.status_code, written.json()["code"]) == refused, written.text
    rows = await stored_rows(db_session)
    assert take_deletion_markers(rows) == ([WRITER] if notice else [])
    assert WRITER not in repr(rows)


@pytest.mark.parametrize("notice", [False, True], ids=["退出", "注销"])
@pytest.mark.parametrize("write_first", [True, False], ids=["写在前", "退出在前"])
async def test_退出写作__退出时仍有写请求_直接发布被拒绝也没有写入(
    app: FastAPI,
    writer: httpx.AsyncClient,
    db_session: AsyncSession,
    write_first: bool,
    notice: bool,
) -> None:
    await seed_writer(db_session)
    save = await _prepared(app, writer, "save")
    post_id = str(await db_session.scalar(select(PostWorkingCopy.id)))
    await db_session.rollback()

    async def publish_then_save() -> tuple[httpx.Response, httpx.Response]:
        # refused before it waits for anything, so a save is what overlaps with leaving
        refused = await writer.post(f"{_ADMIN}/posts/{post_id}/publish", json={"version": 1})
        return refused, await save()

    going = _notify_deleted(writer) if notice else writer.post(_LEAVE, json=_DELETE_ALL)
    writes = publish_then_save()
    answers = await overlapped(
        db_session,
        *((writes, going) if write_first else (going, writes)),
        table="post_working_copies" if write_first else "authors",
    )

    (published, saved), left = answers if write_first else reversed(answers)
    assert (published.status_code, published.json()["code"]) == (403, "review_required")
    assert saved.is_success is write_first, saved.text
    assert left.status_code == 204, left.text
    rows = await stored_rows(db_session)
    assert rows["posts"] == []
    assert take_deletion_markers(rows) == ([WRITER] if notice else [])
    assert WRITER not in repr(rows)


async def test_退出写作__退出时仍有写请求_退出排在注销通知之后得到401(
    writer: httpx.AsyncClient, db_session: AsyncSession
) -> None:
    await seed_writer(db_session)

    # the notice is held before it commits; leaving passes the guard and waits for the list row
    notified, left = await overlapped(
        db_session,
        _notify_deleted(writer),
        writer.post(_LEAVE, json=_DELETE_ALL),
        table="authors",
    )

    assert notified.status_code == 204, notified.text
    assert (left.status_code, left.json()["code"]) == (401, "unauthenticated"), left.text
    rows = await stored_rows(db_session)
    assert take_deletion_markers(rows) == [WRITER]
    assert WRITER not in repr(rows)


async def test_退出写作__退出时仍有写请求_渠道替换也要在名单里(db_session: AsyncSession) -> None:
    drafts = AdminService(
        db_session, public_site_url=SITE, owner_id=WRITER, clock=lambda: datetime.now(UTC)
    )
    data = CreateInput(id=uuid.uuid4(), slug="w", title="题", summary="摘", body_markdown="文")

    # nothing to replace, so no working copy is locked on the way
    with pytest.raises(ForbiddenError):
        await drafts.replace_drafts(data, set())

    assert (await stored_rows(db_session))["post_working_copies"] == []


# -- the stored objects of what was removed (design D3) --


@pytest.fixture
def no_hourly_pass(monkeypatch: pytest.MonkeyPatch) -> None:
    """Without the app's own pass running beside the ones a test makes."""

    async def never(*_: object) -> None:
        return

    monkeypatch.setattr("app.main.run_sweep", never)


def _keys(bucket: Any) -> set[str]:
    return {entry["Key"] for entry in bucket.list_objects_v2(Bucket=BUCKET).get("Contents", [])}


def _names(image: dict[str, Any] | Media) -> tuple[str, str]:
    image_id = image.id if isinstance(image, Media) else uuid.UUID(image["id"])
    return f"media/{image_id.hex}.png", f"trash/{image_id.hex}.png"


async def _removed_at(session: AsyncSession) -> dict[str, datetime | None]:
    query = select(Media.id, Media.object_removed_at).where(Media.user_id == "removed")
    found = {row.id.hex: row.object_removed_at for row in await session.execute(query)}
    await session.rollback()
    return found


async def _sweep(app: FastAPI, now: datetime | None = None) -> None:
    await service.sweep_removed_media(
        app.state.session_factory, app.state.storage, now or datetime.now(UTC)
    )


async def _removed_image(
    session: AsyncSession, *, days_ago: int = 0, owner: str | None = "removed"
) -> Media:
    image = image_row(owner, deleted_at=datetime.now(UTC) - timedelta(days=days_ago))
    session.add(image)
    await session.commit()
    return image


def _errors(caplog: pytest.LogCaptureFixture) -> list[str]:
    return [r.getMessage() for r in caplog.records if r.levelno >= logging.ERROR]


@pytest.mark.usefixtures("no_hourly_pass")
async def test_删除全部内容__图片原文件移走(
    app: FastAPI, writer: httpx.AsyncClient, db_session: AsyncSession, bucket: Any
) -> None:
    await seed_writer(db_session)
    original, trash = _names(await _upload(writer))

    await _leave(writer)  # moved right after the commit, without waiting for the hourly pass

    assert _keys(bucket) == {trash}
    (moved,) = (await _removed_at(db_session)).values()
    assert moved is not None
    await _sweep(app)
    await _sweep(app)
    assert _keys(bucket) == {trash}
    assert list((await _removed_at(db_session)).values()) == [moved]


@pytest.mark.usefixtures("no_hourly_pass")
async def test_站长的内容不受退出与注销影响__清扫不碰站长与保留的图片(
    app: FastAPI, writer: httpx.AsyncClient, db_session: AsyncSession, bucket: Any
) -> None:
    await seed_writer(db_session)
    used, unused = await _upload(writer), await _upload(writer)
    await _publish(app, writer, await _create(writer, "hello", f"![图]({used['url']})"))
    async with same_app_client(app, sub=AUTHOR) as owner:
        kept, deleted = await _upload(owner), await _upload(owner)
        response = await owner.post(f"{_ADMIN}/media/{deleted['id']}/delete")
        assert response.status_code == 204
    # an owner's object that a sweep of every deleted row would move
    left_over = await _removed_image(db_session, owner=None)
    bucket.put_object(Bucket=BUCKET, Key=_names(left_over)[0], Body=b"x")

    await _keep(writer)
    await _sweep(app)
    await _sweep(app)

    assert _keys(bucket) == {
        _names(used)[0],
        _names(unused)[1],
        _names(kept)[0],
        _names(deleted)[1],
        _names(left_over)[0],
    }
    rows = (await stored_rows(db_session))["media"]
    moved = {row["id"].hex for row in rows if row["object_removed_at"]}
    assert moved == {uuid.UUID(unused["id"]).hex}


@pytest.mark.usefixtures("no_hourly_pass")
@pytest.mark.parametrize("operation", ["copy", "delete"])
async def test_删除全部内容__图片原文件移走_存储不可用时下一轮完成(
    app: FastAPI,
    writer: httpx.AsyncClient,
    db_session: AsyncSession,
    bucket: Any,
    monkeypatch: pytest.MonkeyPatch,
    operation: str,
) -> None:
    await seed_writer(db_session)
    image = await _upload(writer)
    original, trash = _names(image)

    async def unavailable(*_: str) -> None:
        raise StorageUnavailable

    with monkeypatch.context() as broken:
        broken.setattr(app.state.storage, operation, unavailable)
        await _leave(writer)
        await _sweep(app)

    assert original in _keys(bucket)
    assert list((await _removed_at(db_session)).values()) == [None]
    async with same_app_client(app, sub=None) as reader:
        assert (await reader.get(f"/api/v1{image['url']}")).status_code == 404

    await _sweep(app)

    assert _keys(bucket) == {trash}
    assert None not in (await _removed_at(db_session)).values()


@pytest.mark.usefixtures("no_hourly_pass")
async def test_删除全部内容__图片原文件移走_拒绝访问时保留原对象(
    app: FastAPI,
    writer: httpx.AsyncClient,  # keeps the app running
    db_session: AsyncSession,
    bucket: Any,
    monkeypatch: pytest.MonkeyPatch,
    caplog: pytest.LogCaptureFixture,
) -> None:
    image = await _removed_image(db_session, days_ago=29)
    original, _ = _names(image)
    bucket.put_object(Bucket=BUCKET, Key=original, Body=b"x")

    async def refused(source: str, target: str) -> bool:
        return False  # what AccessDenied reads as

    monkeypatch.setattr(app.state.storage, "copy", refused)

    await _sweep(app)

    assert _keys(bucket) == {original}
    assert list((await _removed_at(db_session)).values()) == [None]
    assert _errors(caplog) == [f"image object not moved: {original}"]


@pytest.mark.usefixtures("no_hourly_pass")
async def test_删除全部内容__图片原文件移走_超过30天且拒绝复制时删除原对象(
    app: FastAPI,
    writer: httpx.AsyncClient,  # keeps the app running
    db_session: AsyncSession,
    bucket: Any,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    image = await _removed_image(db_session, days_ago=31)
    bucket.put_object(Bucket=BUCKET, Key=_names(image)[0], Body=b"x")

    async def refused(source: str, target: str) -> bool:
        return False

    monkeypatch.setattr(app.state.storage, "copy", refused)

    await _sweep(app)

    assert _keys(bucket) == set()
    assert None not in (await _removed_at(db_session)).values()


@pytest.mark.usefixtures("no_hourly_pass")
async def test_删除全部内容__图片原文件移走_一张出错不挡其余(
    app: FastAPI,
    writer: httpx.AsyncClient,  # keeps the app running
    db_session: AsyncSession,
    bucket: Any,
    monkeypatch: pytest.MonkeyPatch,
    caplog: pytest.LogCaptureFixture,
) -> None:
    images = [await _removed_image(db_session), await _removed_image(db_session)]
    for image in images:
        bucket.put_object(Bucket=BUCKET, Key=_names(image)[0], Body=b"x")
    # read now: later reads of the database expire the rows
    first, second = sorted(image.id for image in images)
    first_original, second_trash = f"media/{first.hex}.png", f"trash/{second.hex}.png"
    copy = app.state.storage.copy

    async def broken_for_first(source: str, target: str) -> bool:
        if source == first_original:
            raise RuntimeError(source)  # whatever it says stays out of the log
        return bool(await copy(source, target))

    monkeypatch.setattr(app.state.storage, "copy", broken_for_first)

    await _sweep(app)

    assert _keys(bucket) == {first_original, second_trash}
    removed_at = await _removed_at(db_session)
    assert removed_at[first.hex] is None and removed_at[second.hex] is not None
    assert _errors(caplog) == ["removed images: image not moved error=RuntimeError"]


@pytest.mark.usefixtures("no_hourly_pass")
@pytest.mark.parametrize(
    ("days_ago", "trashed"), [(31, False), (1, True)], ids=["回收区已清空", "原对象已移走"]
)
async def test_删除全部内容__图片原文件移走_原对象早已不在时记为完成(
    app: FastAPI,
    writer: httpx.AsyncClient,  # keeps the app running
    db_session: AsyncSession,
    bucket: Any,
    caplog: pytest.LogCaptureFixture,
    days_ago: int,
    trashed: bool,
) -> None:
    image = await _removed_image(db_session, days_ago=days_ago)
    if trashed:
        bucket.put_object(Bucket=BUCKET, Key=_names(image)[1], Body=b"x")

    await _sweep(app)

    assert None not in (await _removed_at(db_session)).values()
    assert _errors(caplog) == []


@pytest.mark.usefixtures("no_hourly_pass")
async def test_删除全部内容__图片原文件移走_启动时与每小时各一轮(
    app: FastAPI,
    writer: httpx.AsyncClient,  # keeps the app running
    monkeypatch: pytest.MonkeyPatch,
    caplog: pytest.LogCaptureFixture,
) -> None:
    passes = 0
    slept: list[float] = []

    async def sweep(*_: object) -> None:
        nonlocal passes
        passes += 1
        if passes == 1:
            raise RuntimeError(WRITER)  # whatever it says stays out of the log

    async def nap(seconds: float) -> None:
        slept.append(seconds)
        if len(slept) == 2:
            raise asyncio.CancelledError

    monkeypatch.setattr(service, "sweep_removed_media", sweep)
    monkeypatch.setattr(service, "sleep", nap)

    with pytest.raises(asyncio.CancelledError):
        await service.run_sweep(app.state.session_factory, app.state.storage, app.state.clock)

    assert (passes, slept) == (2, [3600, 3600])
    assert _errors(caplog) == ["removed images: pass failed error=RuntimeError"]


async def test_删除全部内容__图片原文件移走_应用启动即处理(
    postgres_url: str, db_session: AsyncSession, bucket: Any
) -> None:
    image = await _removed_image(db_session)
    original, trash = _names(image)
    bucket.put_object(Bucket=BUCKET, Key=original, Body=b"x")
    app = build_app(postgres_url, media_bucket=BUCKET, s3_endpoint_url=ENDPOINT)

    async with app.router.lifespan_context(app):
        for _ in range(500):  # about five seconds
            if None not in (await _removed_at(db_session)).values():
                break
            await asyncio.sleep(0.01)

    assert _keys(bucket) == {trash}


@pytest.mark.usefixtures("no_hourly_pass")
async def test_删除全部内容__清扫失败不影响退出结果(
    writer: httpx.AsyncClient,
    db_session: AsyncSession,
    monkeypatch: pytest.MonkeyPatch,
    caplog: pytest.LogCaptureFixture,
) -> None:
    await seed_writer(db_session)

    async def broken(*_: object) -> None:
        raise RuntimeError(WRITER)

    monkeypatch.setattr(service, "sweep_removed_media", broken)

    await _leave(writer)

    assert _errors(caplog) == ["removed images: pass failed error=RuntimeError"]


def _atom_authors(document: bytes) -> dict[str, str]:
    atom = "{http://www.w3.org/2005/Atom}"
    return {
        entry.findtext(f"{atom}title", ""): entry.findtext(f"{atom}author/{atom}name", "")
        for entry in ElementTree.fromstring(document).iter(f"{atom}entry")
    }


async def test_匿名文章的署名__搜索与相关文章的缓存在退出后即时换署名(
    app: FastAPI, writer: httpx.AsyncClient, db_session: AsyncSession
) -> None:
    await seed_writer(db_session)
    await _publish(app, writer, await _create(writer, "hello", "数据库索引让查询少读几页"))
    title = "林一的标题 hello"
    await make_post(db_session, "near", published_at=AT, body="数据库索引的列顺序影响查询")
    await make_post(db_session, "far", published_at=AT, title="红烧肉", body="五花肉小火慢炖")

    async with same_app_client(app, sub=None) as reader:

        async def seen() -> tuple[Any, Any, Any, str]:
            found = await reader.get("/api/v1/search", params={"q": "林一的标题"})
            related = await reader.get("/api/v1/posts/near/related")
            by_name = await reader.get("/api/v1/search", params={"q": PEN_NAME})
            updated = (await reader.get("/api/v1/posts/hello")).json()["updatedAt"]
            [hit] = found.json()["items"]
            [item] = related.json()["items"]
            assert (item["slug"], item["title"]) == ("hello", title)
            assert by_name.json()["total"] == 0
            return hit["author"], item["author"], found.headers["etag"], updated

        # builds the index, which stays in the process
        before = await seen()
        await _keep(writer)
        after = await seen()

    assert before[0]["name"] == before[1]["name"] == PEN_NAME
    assert (after[0], after[1]) == (_FORMER, _FORMER)
    assert after[2] != before[2]
    # nothing a check of times could have noticed
    assert after[3] == before[3]


@pytest.mark.parametrize("keep", [True, False])
async def test_匿名文章的署名__站点地图里没有离开者的主页(
    app: FastAPI, writer: httpx.AsyncClient, db_session: AsyncSession, keep: bool
) -> None:
    await seed_writer(db_session)
    await _publish(app, writer, await _create(writer, "hello", _BODY))
    page, post = f"<loc>{SITE}/authors/linyi/</loc>", f"<loc>{SITE}/posts/hello/</loc>"

    async with same_app_client(app, sub=None) as reader:
        before = (await reader.get("/api/v1/sitemap.xml")).text
        await (_keep if keep else _leave)(writer)
        after = (await reader.get("/api/v1/sitemap.xml")).text
        feed = _atom_authors((await reader.get("/api/v1/feed.xml")).content)

    assert page in before and post in before
    assert page not in after
    assert (post in after) is keep
    assert list(feed.values()) == (["已注销的作者 · Former author"] if keep else [])


# -- the follows of an author who goes (author-follows, design D1 and D15) --

_FOLLOWS = "/api/v1/me/follows"
# WRITER is the author here, so the reader who follows is another account
_FOLLOWER = {"Cookie": f"cx_access={reader_token(OTHER_READER)}"}
_GOING = ["delete", "keep", "notice"]
_GOING_IDS = ["删除", "保留匿名", "注销"]


def _following_app(postgres_url: str) -> FastAPI:
    return build_app(postgres_url, author_profiles_enabled=True, author_follows_enabled=True)


async def _follow(client: httpx.AsyncClient, handle: str = "linyi") -> httpx.Response:
    body = {"handle": handle, "following": True}
    return await client.put(_FOLLOWS, json=body, headers=_FOLLOWER)


def _go(client: httpx.AsyncClient, how: str) -> Awaitable[httpx.Response]:
    """The writer leaves, or the login service says the writer's account was deleted."""
    if how == "notice":
        return _notify_deleted(client)
    return client.post(_LEAVE, json=_KEEP if how == "keep" else _DELETE_ALL)


async def _follows_stored(session: AsyncSession) -> int:
    await session.rollback()
    count = await session.scalar(select(func.count()).select_from(AuthorFollow))
    await session.rollback()
    return count or 0


@pytest.mark.parametrize("how", _GOING, ids=_GOING_IDS)
async def test_作者离开以后__删除_保留匿名_注销(
    postgres_url: str, db_session: AsyncSession, how: str
) -> None:
    await seed_writer(db_session)
    await make_post(db_session, "hello", published_at=AT, user_id=WRITER)
    app = _following_app(postgres_url)

    async with admin_client(postgres_url, app=app, sub=WRITER) as writer:
        assert (await _follow(writer)).status_code == 200

        assert (await _go(writer, how)).status_code == 204

        assert await _follows_stored(db_session) == 0
        feed = (await writer.get(f"{_FOLLOWS}/posts", headers=_FOLLOWER)).json()
        assert (feed["items"], feed["followed"]) == ([], 0)
        if how == "keep":
            assert (await writer.get("/api/v1/posts/hello")).json()["author"] == _FORMER

        # joining again: the old address stays taken, and the new page is followed by nobody
        if how != "notice":
            await add_writer(db_session, WRITER)
            await make_profile(db_session, "linyi-again", "林一", user_id=WRITER)
            await make_post(db_session, "again", published_at=AT, user_id=WRITER)
            state = await writer.post(
                f"{_FOLLOWS}/state", json={"handle": "linyi-again"}, headers=_FOLLOWER
            )
            assert state.json() == {"following": False, "self": False}


async def test_作者离开以后__改笔名与停写(postgres_url: str, db_session: AsyncSession) -> None:
    await seed_writer(db_session)
    await make_post(db_session, "hello", published_at=AT, user_id=WRITER)
    # writers rename only while open writing is on, and the site owner approves the new name
    app = build_app(postgres_url, open_writing=True, author_follows_enabled=True)

    async def names(client: httpx.AsyncClient) -> tuple[list[str], list[tuple[str, str]]]:
        listed = (await client.get(_FOLLOWS, headers=_FOLLOWER)).json()["items"]
        feed = (await client.get(f"{_FOLLOWS}/posts", headers=_FOLLOWER)).json()["items"]
        return (
            [item["name"] for item in listed],
            [(item["slug"], item["author"]["name"]) for item in feed],
        )

    async with (
        admin_client(postgres_url, app=app, sub=WRITER) as writer,
        same_app_client(app, sub=AUTHOR) as owner,
    ):
        assert (await _follow(writer)).status_code == 200
        renamed = await writer.put(f"{_ADMIN}/profile", json={"name": "林二", "bio": ""})
        assert renamed.status_code == 200, renamed.text
        assert await names(writer) == (["林一笔名"], [("hello", "林一笔名")])

        [waiting] = (await owner.get(f"{_ADMIN}/profile-reviews")).json()["items"]
        seen = {"profileId": waiting["profileId"], "seen": waiting["seen"]}
        approved = await owner.post(f"{_ADMIN}/profile-reviews/approve", json=seen)
        assert approved.status_code == 204, approved.text
        stopped = await owner.post(
            f"{_ADMIN}/site/writers/stop", json={"profileId": waiting["profileId"]}
        )
        assert stopped.status_code == 200, stopped.text

        assert await names(writer) == (["林二"], [("hello", "林二")])
        assert await _follows_stored(db_session) == 1

        # a stopped writer can still leave, and the follows go then
        assert (await writer.post(_LEAVE, json=_KEEP)).status_code == 204
        assert await _follows_stored(db_session) == 0


@pytest.mark.parametrize("how", ["delete", "keep"], ids=["删除全部内容", "保留已发布文章"])
@pytest.mark.parametrize(
    "state", ["open", "closed", "stopped"], ids=["还能再写", "写作关着", "被停写"]
)
async def test_退出页写清楚后果__本人的关注留着别人的删掉(
    postgres_url: str, db_session: AsyncSession, state: str, how: str
) -> None:
    await seed_writer(db_session)
    await make_post(db_session, "hello", published_at=AT, user_id=WRITER)
    await make_profile(db_session, "yi", "乙", user_id=WRITER_B)
    await make_post(db_session, "theirs", published_at=AT, user_id=WRITER_B)
    app = build_app(
        postgres_url,
        open_writing=state != "closed",
        author_profiles_enabled=True,
        author_follows_enabled=True,
    )

    async with admin_client(postgres_url, app=app, sub=WRITER) as writer:
        mine = await writer.put(_FOLLOWS, json={"handle": "yi", "following": True})
        assert mine.status_code == 200, mine.text
        assert (await _follow(writer)).status_code == 200
        if state == "stopped":
            await stop_writing(db_session, WRITER, datetime.now(UTC))
            await db_session.commit()

        assert (await _go(writer, how)).status_code == 204

        # the follow of the page that went is gone, the one the writer made is not
        assert await _follows_stored(db_session) == 1
        exported = (await writer.get("/api/v1/me/export")).json()["follows"]
        assert [(follow["name"], follow["handle"]) for follow in exported] == [("乙", "yi")]


@pytest.mark.parametrize("how", _GOING, ids=_GOING_IDS)
@pytest.mark.parametrize("follow_first", [True, False], ids=["关注在前", "离开在前"])
async def test_作者离开以后__退出与关注同时到(
    postgres_url: str, db_session: AsyncSession, follow_first: bool, how: str
) -> None:
    await seed_writer(db_session)
    await make_post(db_session, "hello", published_at=AT, user_id=WRITER)
    app = _following_app(postgres_url)

    async with admin_client(postgres_url, app=app, sub=WRITER) as writer:
        follow, going = _follow(writer), _go(writer, how)
        responses = await overlapped(
            db_session,
            *((follow, going) if follow_first else (going, follow)),
            table="author_follows",
        )

    followed, left = responses if follow_first else reversed(responses)
    assert (followed.status_code, left.status_code) == (200 if follow_first else 404, 204), (
        followed.text
    )
    assert await _follows_stored(db_session) == 0


async def test_作者离开以后__关注进行中账号注销(
    postgres_url: str, db_session: AsyncSession
) -> None:
    """The follow is held between reaching the profile and storing the follow, on the follower's
    own row: no table lock holds the notice up, so whatever it waits for is the follow."""
    await seed_writer(db_session)
    await make_post(db_session, "hello", published_at=AT, user_id=WRITER)
    db_session.add(Reader(user_id=OTHER_READER))
    await db_session.commit()
    app = _following_app(postgres_url)
    # a later nickname, so that following has to update the row
    renamed = reader_token(OTHER_READER, nickname="新", nickname_rev=9)
    waiting = text("SELECT count(*) FROM pg_locks WHERE NOT granted")

    async def waits(requests: int, unless_done: asyncio.Task[Any] | None = None) -> None:
        for _ in range(1000):  # about ten seconds
            if unless_done and unless_done.done():
                return
            if (await db_session.execute(waiting)).scalar_one() == requests:
                return
            await asyncio.sleep(0.01)
        pytest.fail("the requests never waited together")

    async with admin_client(postgres_url, app=app, sub=WRITER) as writer:
        await db_session.execute(text("SELECT 1 FROM readers FOR UPDATE"))
        follow = asyncio.create_task(
            writer.put(
                _FOLLOWS,
                json={"handle": "linyi", "following": True},
                headers={"Cookie": f"cx_access={renamed}"},
            )
        )
        await waits(1)
        notice = asyncio.create_task(_notify_deleted(writer))
        # until the notice waits for the follow too, or has not waited for it at all
        await waits(2, unless_done=notice)
        await db_session.commit()
        async with asyncio.timeout(30):
            followed, notified = await asyncio.gather(follow, notice)

    assert (followed.status_code, notified.status_code) == (200, 204), followed.text
    assert await _follows_stored(db_session) == 0


# -- the times leaving writes (add-profile-review data: to the day only) --


async def _today(session: AsyncSession) -> set[datetime]:
    """The start of the day by this process's clock and by the database's."""
    stored = await session.scalar(select(func.now()))
    await session.rollback()
    assert stored is not None
    return {day_start(datetime.now(UTC)), day_start(stored)}


def _coarse(at: datetime) -> bool:
    """Midnight here, or the start of a month as the retired address has it."""
    month = at.astimezone(UTC).replace(day=1, hour=0, minute=0, second=0, microsecond=0)
    return at in (day_start(at), month)


@pytest.mark.usefixtures("no_hourly_pass")
async def test_离开时写下的时间对不回账号__注销后扫描全部时间(
    app: FastAPI, writer: httpx.AsyncClient, db_session: AsyncSession
) -> None:
    await seed_others(db_session)
    await seed_writer(db_session)
    await _published_with_image(app, writer)
    await _create(writer, "draft", _BODY)
    image = await _upload(writer)
    assert (await writer.post(f"{_ADMIN}/media/{image['id']}/delete")).status_code == 204
    await age_times(db_session, timedelta(days=7))
    # followed just before the notice, both ways: by them, and by a reader of theirs
    pages = {p.user_id: p.id for p in await db_session.scalars(select(AuthorProfile))}
    db_session.add_all(
        [
            AuthorFollow(user_id=WRITER, author_id=pages[None]),
            AuthorFollow(user_id=AUTHOR, author_id=pages[WRITER]),
        ]
    )
    await db_session.commit()

    assert (await _notify_deleted(writer)).status_code == 204
    await _sweep(app)

    assert None not in (await _removed_at(db_session)).values()
    times = await stored_times(db_session)
    (marker,) = [at for table, column, at in times if (table, column) == _MARKED]
    linked = [
        (table, column, at)
        for table, column, at in times
        if table != _MARKED[0] and not _coarse(at) and abs(at - marker) < timedelta(minutes=1)
    ]
    assert linked == []


_MARKED = ("deleted_accounts", "created_at")


@pytest.mark.parametrize("way", [_leave, _keep], ids=["删除全部", "保留匿名"])
async def test_离开时写下的时间对不回账号__两种退出方式(
    app: FastAPI,
    writer: httpx.AsyncClient,
    db_session: AsyncSession,
    way: Callable[[httpx.AsyncClient], Awaitable[None]],
) -> None:
    await seed_writer(db_session)
    await _published_with_image(app, writer)
    await _upload(writer)  # referred to by nothing
    await _create(writer, "draft", _BODY)
    await age_times(db_session, timedelta(days=7))
    updated = await db_session.scalar(select(Post.updated_at))
    before = await _today(db_session)

    await way(writer)

    days = before | await _today(db_session)
    rows = await stored_rows(db_session)
    written = [
        row[column]
        for name, column in (
            ("post_working_copies", "deleted_at"),
            ("media", "deleted_at"),
            ("media", "object_removed_at"),
        )
        for row in rows[name]
        if row["user_id"] == "removed"
    ]
    # the draft and the unused picture at least, and that picture's original
    assert len(written) >= 3
    assert None not in written and set(written) <= days
    if way is _keep:
        assert [row["updated_at"] for row in rows["posts"]] == [updated]


@pytest.mark.usefixtures("no_hourly_pass")
async def test_离开时写下的时间对不回账号__到期清理不提前(
    app: FastAPI,
    writer: httpx.AsyncClient,  # keeps the app running
    db_session: AsyncSession,
    bucket: Any,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    left = datetime(2030, 1, 1, 15, 0, tzinfo=UTC)  # 23:00 in Shanghai
    image = image_row("removed", deleted_at=day_start(left))
    db_session.add(image)
    await db_session.commit()
    original, _ = _names(image)
    bucket.put_object(Bucket=BUCKET, Key=original, Body=b"x")

    async def refused(source: str, target: str) -> bool:
        return False

    monkeypatch.setattr(app.state.storage, "copy", refused)

    await _sweep(app, left + timedelta(days=30, hours=-1))
    assert _keys(bucket) == {original}

    await _sweep(app, left + timedelta(days=31))
    assert _keys(bucket) == set()


# -- content no longer public keeps its times only to the day --


_TIMES = ("created_at", "updated_at", "deleted_at")
_CONTENT = ("posts", "post_slugs", "post_working_copies", "media")
Rows = dict[str, list[dict[str, Any]]]


async def _readers_of_the_others(session: AsyncSession) -> None:
    """Reading data of the site owner and the other writer, on a post of the owner's."""
    post = await make_post(session, "reacted", published_at=AT)
    for account in (AUTHOR, WRITER_B):
        session.add(Reader(user_id=account, nickname="昵称"))
        session.add(PostLike(post_id=post.id, user_id=account))
        session.add(PostFavorite(post_id=post.id, user_id=account))
    await session.commit()


def _split(rows: Rows) -> tuple[Rows, Rows]:
    """The writer's rows and everybody else's; a row with no owner column is its post's. What
    leaving itself adds, the retired address and the deletion marker, is in neither."""
    posts = {row["id"] for row in rows["posts"] if row["user_id"] == WRITER}
    mine: Rows = {}
    others: Rows = {}
    for table, found in rows.items():
        if table in ("retired_handles", "deleted_accounts"):
            continue
        mine[table], others[table] = [], []
        for row in found:
            theirs = row["user_id"] == WRITER if "user_id" in row else row.get("post_id") in posts
            (mine if theirs else others)[table].append(row)
    assert all(others[table] for table in (*_CONTENT, "readers", "post_likes", "post_favorites"))
    return mine, others


def _without(rows: Rows, mine: Rows) -> Rows:
    """Everybody else's rows once the writer has left, told by primary key: the writer's have
    changed owner. Like `_split`, leaves out what leaving itself adds."""
    rest: Rows = {}
    for table, theirs in mine.items():
        columns = [column.name for column in Base.metadata.tables[table].primary_key.columns]
        gone = {tuple(row[name] for name in columns) for row in theirs}
        rest[table] = [
            row for row in rows[table] if tuple(row[name] for name in columns) not in gone
        ]
    return rest


def _now_of(rows: Rows, table: str, old: dict[str, Any]) -> dict[str, Any]:
    key = "slug" if table == "post_slugs" else "id"
    (found,) = [row for row in rows[table] if row[key] == old[key]]
    return found


@pytest.mark.usefixtures("no_hourly_pass")
async def test_不再公开的内容时间只留到天__刚存过稿就注销(
    app: FastAPI, writer: httpx.AsyncClient, db_session: AsyncSession
) -> None:
    await seed_others(db_session)
    await _readers_of_the_others(db_session)
    await seed_writer(db_session)
    body = f"{_BODY} ![图]({(await _upload(writer))['url']})"
    post_id = await _create(writer, "hello", body)
    version = await _publish(app, writer, post_id)
    old_image = await _upload(writer)
    old_draft = await _create(writer, "old-draft", _BODY)
    await age_times(db_session, timedelta(days=7))

    # changed and approved, a draft saved, an image uploaded, another image and a draft deleted
    edit = {"version": version, "slug": "hello-again", "title": "改", "summary": "摘"}
    saved = await writer.put(f"{_ADMIN}/posts/{post_id}", json=edit | {"bodyMarkdown": body})
    assert saved.status_code == 200, saved.text
    await publish_as_owner_approved(app, writer, post_id)
    await _create(writer, "draft", _BODY)
    await _upload(writer)
    removed = await writer.post(f"{_ADMIN}/media/{old_image['id']}/delete")
    dropped = await writer.post(f"{_ADMIN}/posts/{old_draft}/delete", json={"version": 1})
    assert (removed.status_code, dropped.status_code) == (204, 204)

    before = await stored_rows(db_session)
    mine, others = _split(before)
    recent = datetime.now(UTC) - timedelta(minutes=1)
    # every kind of time that could be matched is there to begin with
    for table in _CONTENT:
        assert mine[table], table
        for column in _TIMES:
            if column in mine[table][0] and (table, column) != ("posts", "created_at"):
                assert any(row[column] and row[column] > recent for row in mine[table]), (
                    table,
                    column,
                )

    assert (await _notify_deleted(writer)).status_code == 204
    await _sweep(app)

    assert None not in (await _removed_at(db_session)).values()
    times = await stored_times(db_session)
    (marker,) = [at for table, column, at in times if (table, column) == _MARKED]
    linked = [
        (table, column, at)
        for table, column, at in times
        if table != _MARKED[0] and not _coarse(at) and abs(at - marker) < timedelta(minutes=1)
    ]
    assert linked == []
    after = await stored_rows(db_session)
    for table in _CONTENT:
        for old in mine[table]:
            now = _now_of(after, table, old)
            for column in _TIMES:
                if old.get(column) is not None:
                    assert now[column] == day_start(old[column]), (table, column)
    # the first publication was public then, and stays
    for old in mine["posts"]:
        assert _now_of(after, "posts", old)["published_at"] == old["published_at"]
    assert _without(after, mine) == others


@pytest.mark.usefixtures("no_hourly_pass")
async def test_不再公开的内容时间只留到天__刚改过就保留退出(
    app: FastAPI, writer: httpx.AsyncClient, db_session: AsyncSession
) -> None:
    await seed_others(db_session)
    await _readers_of_the_others(db_session)
    await seed_writer(db_session)
    body = f"{_BODY} ![图]({(await _upload(writer))['url']})"
    post_id = await _create(writer, "hello", body)
    version = await _publish(app, writer, post_id)
    await age_times(db_session, timedelta(days=7))
    edit = {"version": version, "slug": "hello", "title": "改", "summary": "摘"}
    saved = await writer.put(f"{_ADMIN}/posts/{post_id}", json=edit | {"bodyMarkdown": body})
    assert saved.status_code == 200, saved.text
    # public once and taken offline: nobody can read it any more, so it is not kept
    off = await _create(writer, "off", _BODY)
    taken = await writer.post(
        f"{_ADMIN}/posts/{off}/unpublish", json={"version": await _publish(app, writer, off)}
    )
    assert taken.status_code == 200, taken.text
    mine, others = _split(await stored_rows(db_session))
    (copy,) = [row for row in mine["post_working_copies"] if str(row["id"]) == post_id]
    (address,) = [row for row in mine["post_slugs"] if str(row["post_id"]) == off]
    for recent in (copy["updated_at"], address["created_at"], address["updated_at"]):
        assert recent > datetime.now(UTC) - timedelta(minutes=1)

    await _keep(writer)
    await _sweep(app)

    after = await stored_rows(db_session)
    now = _now_of(after, "post_slugs", address)
    for column in ("created_at", "updated_at"):
        assert now[column] == day_start(address[column]), column
    public = {
        "posts": [row for row in mine["posts"] if str(row["id"]) == post_id],
        "post_slugs": [row for row in mine["post_slugs"] if str(row["post_id"]) == post_id],
        "media": mine["media"],
    }
    for table, rows in public.items():
        assert rows, table
        for old in rows:
            now = _now_of(after, table, old)
            for column in (*_TIMES, "published_at", "object_removed_at"):
                assert now.get(column) == old.get(column), (table, column)
    kept = _now_of(after, "post_working_copies", copy)
    assert (kept["user_id"], kept["deleted_at"]) == ("departed", None)
    for column in ("created_at", "updated_at"):
        assert kept[column] == day_start(copy[column]), column
    assert _without(after, mine) == others


@pytest.mark.usefixtures("no_hourly_pass")
async def test_不再公开的内容时间只留到天__更早自己删的图(
    app: FastAPI,
    writer: httpx.AsyncClient,
    db_session: AsyncSession,
    bucket: Any,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    deleted = datetime(2026, 12, 1, 15, 0, tzinfo=UTC)  # 23:00 in Shanghai
    await seed_writer(db_session)
    image = image_row(WRITER, created_at=deleted, updated_at=deleted, deleted_at=deleted)
    db_session.add(image)
    await db_session.commit()
    original, _ = _names(image)
    bucket.put_object(Bucket=BUCKET, Key=original, Body=b"x")

    async def refused(source: str, target: str) -> bool:
        return False

    monkeypatch.setattr(app.state.storage, "copy", refused)

    assert (await _notify_deleted(writer)).status_code == 204

    (row,) = (await stored_rows(db_session))["media"]
    assert [row[column] for column in _TIMES] == [day_start(deleted)] * 3
    await _sweep(app, deleted + timedelta(days=30, hours=-1))
    assert _keys(bucket) == {original}
    await _sweep(app, deleted + timedelta(days=31))
    assert _keys(bucket) == set()

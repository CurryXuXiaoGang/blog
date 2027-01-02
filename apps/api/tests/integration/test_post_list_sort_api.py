"""The public list ordered by likes or by views."""

from __future__ import annotations

import uuid
from collections.abc import AsyncIterator, Iterator
from contextlib import asynccontextmanager
from datetime import UTC, datetime, timedelta
from typing import Any

import httpx
import pytest
from sqlalchemy import event
from sqlalchemy.ext.asyncio import AsyncSession

from app.content import repositories
from app.content.interactions.models import PostLike, PostViewCount
from app.content.models import Post, PostStatus
from app.content.schemas import SortKey
from tests.integration.admin_client import (
    WRITER,
    add_writer,
    admin_client,
    build_app,
    publish_as_owner_approved,
    same_app_client,
)
from tests.integration.posts_factory import make_post, make_profile

_URL = "/api/v1/posts"
_T = datetime(2025, 12, 1, 8, 0, tzinfo=UTC)
_ALL = ["latest", "likes", "views"]


@asynccontextmanager
async def _client(
    postgres_url: str, *, likes: bool = True, views: bool = True, **settings: Any
) -> AsyncIterator[httpx.AsyncClient]:
    app = build_app(postgres_url, reactions_enabled=likes, view_count_enabled=views, **settings)
    async with admin_client(postgres_url, app=app, cookie=None, origin=None) as client:
        yield client


async def _count(
    session: AsyncSession, post_id: uuid.UUID, *, views: int | None, likes: int
) -> None:
    if views is not None:
        session.add(PostViewCount(post_id=post_id, views=views))
    session.add_all(PostLike(post_id=post_id, user_id=f"reader-{n}") for n in range(likes))
    await session.commit()


async def _post(
    session: AsyncSession,
    slug: str,
    *,
    day: int = 0,
    views: int | None = None,
    likes: int = 0,
    status: str = PostStatus.PUBLISHED,
    **content: Any,
) -> Post:
    at = _T + timedelta(days=day)
    post = await make_post(session, slug, status=status, published_at=at, **content)
    await _count(session, post.id, views=views, likes=likes)
    return post


async def _get(client: httpx.AsyncClient, **params: str | int) -> dict[str, Any]:
    response = await client.get(_URL, params=params)
    assert response.status_code == 200, response.text
    body: dict[str, Any] = response.json()
    return body


def _slugs(body: dict[str, Any]) -> list[str]:
    return [item["slug"] for item in body["items"]]


async def _three(session: AsyncSession) -> None:
    await _post(session, "jia", day=0, views=5, likes=3)
    await _post(session, "yi", day=1, views=9, likes=3)
    await _post(session, "bing", day=2)


async def test_列表接口的排序__三种排序(postgres_url: str, db_session: AsyncSession) -> None:
    await _three(db_session)

    async with _client(postgres_url) as client:
        latest = await _get(client, sort="latest")
        liked = await _get(client, sort="likes")
        read = await _get(client, sort="views")
        plain = await _get(client)

    assert _slugs(latest) == ["bing", "yi", "jia"]
    assert _slugs(liked) == ["yi", "jia", "bing"]
    assert _slugs(read) == ["yi", "jia"]
    assert plain == latest
    assert read["total"] == 2
    # each post's own numbers, whatever the ordering joins
    assert [(item["views"], item["likes"]) for item in read["items"]] == [(9, 3), (5, 3)]
    assert [(item["views"], item["likes"]) for item in liked["items"]] == [(9, 3), (5, 3), (0, 0)]
    for body in (latest, liked, read):
        assert body["sorts"] == _ALL


@pytest.mark.parametrize(
    ("likes", "views", "off", "on", "sorts"),
    [
        (False, True, ["likes"], ["views", None], ["latest", "views"]),
        (True, False, ["views"], ["likes", None], ["latest", "likes"]),
        (False, False, ["likes", "views"], ["latest", None], ["latest"]),
    ],
)
async def test_列表接口的排序__开关关着(
    postgres_url: str,
    db_session: AsyncSession,
    likes: bool,
    views: bool,
    off: list[str],
    on: list[str | None],
    sorts: list[str],
) -> None:
    await _three(db_session)

    async with _client(postgres_url, likes=likes, views=views) as client:
        for sort in off:
            response = await client.get(_URL, params={"sort": sort})
            assert response.status_code == 404, sort
            assert response.headers["content-type"].startswith("application/problem+json")
            assert response.headers["cache-control"] == "no-store"
        for name in on:
            body = await _get(client, **({} if name is None else {"sort": name}))
            assert body["sorts"] == sorts
        assert _slugs(body) == ["bing", "yi", "jia"]  # without sort: by time, as before


@pytest.mark.parametrize(
    "query", ["sort=hot", "sort=", "sort=likes&sort=likes", "sort=x&sort=views"]
)
async def test_列表接口的排序__不合法(postgres_url: str, query: str) -> None:
    async with _client(postgres_url) as client:
        response = await client.get(f"{_URL}?{query}")

    assert response.status_code == 400
    assert response.headers["content-type"].startswith("application/problem+json")


async def test_列表接口的排序__下线的文章(postgres_url: str, db_session: AsyncSession) -> None:
    await _three(db_session)
    gone = await _post(db_session, "gone", day=3, views=100)
    await _post(db_session, "draft", day=4, views=50, status=PostStatus.DRAFT)

    async with _client(postgres_url) as client:
        assert _slugs(await _get(client, sort="views")) == ["gone", "yi", "jia"]
        gone.status = PostStatus.UNPUBLISHED
        await db_session.commit()
        after = await _get(client, sort="views")

    assert (_slugs(after), after["total"]) == (["yi", "jia"], 2)


async def test_列表接口的排序__没通过的改动与下线的文章不上榜(
    postgres_url: str, db_session: AsyncSession
) -> None:
    await add_writer(db_session, WRITER)
    await make_profile(db_session, "jia", "甲", user_id=WRITER)
    await _post(db_session, "first", day=0, views=2, likes=2)
    await _post(db_session, "second", day=1, views=1, likes=1)
    await _post(db_session, "draft", views=1000, likes=20, status=PostStatus.DRAFT)
    await _post(db_session, "gone", views=1000, likes=20, status=PostStatus.UNPUBLISHED)
    # a listed writer writes only while open writing is on (add-open-writing D22)
    app = build_app(
        postgres_url, open_writing=True, reactions_enabled=True, view_count_enabled=True
    )
    admin = "/api/v1/admin/posts"
    changed, new = uuid.uuid4(), uuid.uuid4()

    def content(slug: str, title: str) -> dict[str, Any]:
        return {"slug": slug, "title": title, "summary": "摘要", "bodyMarkdown": "正文", "tags": []}

    async def save(writer: httpx.AsyncClient, post_id: uuid.UUID, body: dict[str, Any]) -> None:
        response = await writer.post(admin, json=body | {"id": str(post_id)})
        assert response.is_success, response.text

    async def submit(writer: httpx.AsyncClient, post_id: uuid.UUID) -> None:
        version = (await writer.get(f"{admin}/{post_id}")).json()["version"]
        response = await writer.post(f"{admin}/{post_id}/submit", json={"version": version})
        assert response.status_code == 200, response.text

    async with (
        admin_client(postgres_url, app=app, sub=WRITER) as writer,
        same_app_client(app, sub=None) as reader,
    ):
        await save(writer, changed, content("shown", "公开的标题"))
        await publish_as_owner_approved(app, writer, changed)
        await _count(db_session, changed, views=500, likes=10)
        version = (await writer.get(f"{admin}/{changed}")).json()["version"]
        body = content("shown", "待审的标题") | {"version": version}
        response = await writer.put(f"{admin}/{changed}", json=body)
        assert response.status_code == 200, response.text
        await submit(writer, changed)
        # never approved, so it has no public row that could be read or liked
        await save(writer, new, content("waiting", "新文章"))
        await submit(writer, new)

        for sort in ("likes", "views"):
            listed = await _get(reader, sort=sort)
            assert _slugs(listed) == ["shown", "first", "second"], sort
            assert listed["total"] == 3
            assert listed["items"][0]["title"] == "公开的标题"


async def test_列表接口的排序__没人读过不上榜(postgres_url: str, db_session: AsyncSession) -> None:
    await _post(db_session, "read", day=0, views=1)
    await _post(db_session, "zero", day=1, views=0)
    await _post(db_session, "none", day=2)

    async with _client(postgres_url) as client:
        body = await _get(client, sort="views")

    assert (_slugs(body), body["total"]) == (["read"], 1)


@pytest.mark.parametrize("sort", ["likes", "views"])
async def test_列表接口的排序__平手翻页不重不漏(
    postgres_url: str, db_session: AsyncSession, sort: str
) -> None:
    posts = [await _post(db_session, f"p{n}", views=4, likes=2) for n in range(5)]
    by_id = [str(p.id) for p in posts]
    slug_of = {str(p.id): f"p{n}" for n, p in enumerate(posts)}
    expected = [slug_of[i] for i in sorted(by_id, reverse=True)]

    async with _client(postgres_url) as client:
        pages = [await _get(client, sort=sort, page=n, page_size=2) for n in (1, 2, 3)]

    assert [slug for page in pages for slug in _slugs(page)] == expected
    assert [page["total"] for page in pages] == [5, 5, 5]


@pytest.mark.parametrize("sort", ["likes", "views"])
@pytest.mark.parametrize(
    "condition",
    [{"tag": "示例"}, {"month": "2025-12"}, {"language": "en"}, {"author": "jia"}],
)
async def test_列表接口的排序__与其他条件一起用(
    postgres_url: str, db_session: AsyncSession, sort: str, condition: dict[str, str]
) -> None:
    await make_profile(db_session, "jia", "甲", user_id=WRITER)
    matching: dict[str, Any] = {"tags": ["示例"], "language": "en", "user_id": WRITER}
    await _post(db_session, "less", day=1, views=2, likes=1, **matching)
    await _post(db_session, "more", day=0, views=8, likes=4, **matching)
    # fails all four conditions, with more of both numbers than either
    await _post(db_session, "other", day=40, views=100, likes=9)

    async with _client(postgres_url, author_profiles_enabled=True) as client:
        body = await _get(client, sort=sort, **condition)

    assert (_slugs(body), body["total"]) == (["more", "less"], 2)


async def test_列表接口的排序__未知作者也带可用的取值(postgres_url: str) -> None:
    async with _client(postgres_url, author_profiles_enabled=True) as client:
        body = await _get(client, sort="likes", author="nobody")

    assert (body["items"], body["total"], body["sorts"]) == ([], 0, _ALL)


def _nodes(node: dict[str, Any]) -> Iterator[dict[str, Any]]:
    yield node
    for child in node.get("Plans", []):
        yield from _nodes(child)


@pytest.mark.parametrize("sort", _ALL)
async def test_列表接口的排序__不给跳过的文章数数(db_session: AsyncSession, sort: SortKey) -> None:
    for n in range(6):
        await _post(db_session, f"p{n}", day=n, views=n + 1, likes=1)
    connection = await db_session.connection()
    sent: list[tuple[str, Any]] = []

    def record(_conn: Any, _cursor: Any, sql: str, params: Any, *_: Any) -> None:
        sent.append((sql, params))

    event.listen(connection.sync_connection, "before_cursor_execute", record)
    rows = await repositories.list_published(
        db_session, offset=4, limit=2, with_views=True, with_likes=True, sort=sort
    )
    event.remove(connection.sync_connection, "before_cursor_execute", record)
    assert [row.slug for row in rows] == ["p1", "p0"]
    ((sql, params),) = sent
    explained = await connection.exec_driver_sql(f"EXPLAIN (ANALYZE, FORMAT JSON) {sql}", params)

    # how often each count of a row's own post ran, by the table it reads
    runs = {
        inner["Relation Name"]: node["Actual Loops"]
        for node in _nodes(explained.scalar_one()[0]["Plan"])
        if node.get("Parent Relationship") == "SubPlan"
        for inner in _nodes(node)
        if "Relation Name" in inner
    }
    assert runs == {"post_view_counts": len(rows), "post_likes": len(rows)}

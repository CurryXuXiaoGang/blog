from __future__ import annotations

from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from datetime import UTC, datetime, timedelta

import pytest
from httpx import ASGITransport, AsyncClient
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from app.content import services
from app.content.models import PostStatus
from app.core.config import Settings
from app.main import create_app
from tests.integration.posts_factory import make_post

_URL = "/api/v1/posts"
_ORIGIN = "https://curryxu.com"
_T = datetime(2026, 1, 1, 8, 0, tzinfo=UTC)


@pytest.fixture(autouse=True)
def _default_site_config(monkeypatch: pytest.MonkeyPatch) -> None:
    # "线上配置" means the code defaults, whatever the developer's shell exports
    monkeypatch.delenv("CORS_ALLOW_ORIGIN", raising=False)
    monkeypatch.delenv("PUBLIC_SITE_URL", raising=False)


@asynccontextmanager
async def _configured_client(settings: Settings) -> AsyncIterator[AsyncClient]:
    app = create_app(settings=settings)
    async with (
        app.router.lifespan_context(app),
        AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as ac,
    ):
        yield ac


async def _published(session: AsyncSession, count: int) -> None:
    """Posts p1..pN, pN being the newest."""
    for n in range(1, count + 1):
        await make_post(session, f"p{n}", published_at=_T + timedelta(days=n), body="# 正文")


async def test_公开文章列表接口__取最近三篇(client: AsyncClient, db_session: AsyncSession) -> None:
    await _published(db_session, 5)

    response = await client.get(_URL, params={"page_size": 3})

    assert response.status_code == 200
    body = response.json()
    assert (body["page"], body["pageSize"], body["total"]) == (1, 3, 5)
    assert [item["slug"] for item in body["items"]] == ["p5", "p4", "p3"]
    assert body["items"][0] == {
        "slug": "p5",
        "title": "p5",
        "summary": "摘要",
        "coverImageUrl": None,
        "url": "https://blog.curryxu.com/posts/p5/",
        "publishedAt": "2026-01-06T08:00:00Z",
        "updatedAt": "2026-01-06T08:00:00Z",
        "readingMinutes": 1,
    }
    assert "bodyMarkdown" not in response.text


async def test_公开文章列表接口__没有文章(client: AsyncClient, db_session: AsyncSession) -> None:
    await make_post(db_session, "draft", status=PostStatus.DRAFT, published_at=None)

    response = await client.get(_URL, params={"page_size": 3})

    assert response.status_code == 200
    assert response.json()["items"] == []
    assert response.json()["total"] == 0


async def test_公开文章列表接口__只给当前slug且下线文章不出现(
    client: AsyncClient, db_session: AsyncSession
) -> None:
    await make_post(db_session, "new-name", published_at=_T, old_slugs=("old-name",))
    await make_post(db_session, "gone", status=PostStatus.UNPUBLISHED, published_at=_T)

    body = (await client.get(_URL)).json()

    assert [item["slug"] for item in body["items"]] == ["new-name"]
    assert (body["total"], body["pageSize"]) == (1, 10)


async def test_文章内容与状态__写入一篇完整的已发布文章后公开列表接口返回1篇(
    client: AsyncClient, db_session: AsyncSession
) -> None:
    await make_post(db_session, "complete", published_at=_T, title="标题", body="正文")

    response = await client.get(_URL)

    assert response.status_code == 200
    assert response.json()["total"] == 1
    assert len(response.json()["items"]) == 1


async def test_公开文章列表接口__参数超限(client: AsyncClient) -> None:
    for params in ({"page_size": 51}, {"page_size": 0}, {"page": 0}):
        response = await client.get(_URL, params=params)
        assert response.status_code == 400, params
        assert response.headers["content-type"].startswith("application/problem+json")


async def test_公开文章列表接口__极大页码返回空列表(
    client: AsyncClient, db_session: AsyncSession
) -> None:
    await _published(db_session, 1)

    response = await client.get(_URL, params={"page": 10**30})

    assert response.status_code == 200
    assert response.json()["items"] == []
    assert response.json()["total"] == 1


async def test_公开文章列表接口__发布时间相同时分页不重不漏(
    client: AsyncClient, db_session: AsyncSession
) -> None:
    posts = [await make_post(db_session, f"same{n}", published_at=_T) for n in range(5)]
    expected = [p.title for p in sorted(posts, key=lambda p: p.id, reverse=True)]

    seen: list[str] = []
    for page in (1, 2, 3):
        response = await client.get(_URL, params={"page": page, "page_size": 2})
        assert response.status_code == 200
        seen += [item["slug"] for item in response.json()["items"]]

    assert seen == expected


async def test_公开文章列表接口__数据库时区不是UTC时仍给UTC时间(db_session: AsyncSession) -> None:
    await make_post(db_session, "a", published_at=_T)
    await db_session.execute(text("SET TIME ZONE 'Asia/Shanghai'"))
    db_session.expire_all()

    result = await services.list_posts(
        db_session, page=1, page_size=10, public_site_url="https://blog.curryxu.com"
    )

    assert result.items[0].published_at.utcoffset() == timedelta(0)
    assert result.items[0].updated_at.utcoffset() == timedelta(0)


async def test_公开文章列表接口__对外接口不能写入(client: AsyncClient) -> None:
    response = await client.post(_URL, json={"title": "x"})

    assert response.status_code == 405


async def test_列表接口缓存与下线即时生效__内容未变返回304(
    client: AsyncClient, db_session: AsyncSession
) -> None:
    await _published(db_session, 1)
    first = await client.get(_URL)
    etag = first.headers["etag"]
    assert first.headers["cache-control"] == "no-cache"

    for value in (etag, f"W/{etag}", f'"other", W/{etag}'):
        response = await client.get(_URL, headers={"If-None-Match": value})
        assert response.status_code == 304, value
        assert response.content == b""
        assert response.headers["etag"] == etag
        assert response.headers["cache-control"] == "no-cache"

    stale = await client.get(_URL, headers={"If-None-Match": '"other"'})
    assert stale.status_code == 200


async def test_列表接口缓存与下线即时生效__下线后立即生效(
    client: AsyncClient, db_session: AsyncSession
) -> None:
    post = await make_post(db_session, "a", published_at=_T)
    etag = (await client.get(_URL)).headers["etag"]

    post.status = PostStatus.UNPUBLISHED
    await db_session.commit()
    response = await client.get(_URL, headers={"If-None-Match": etag})

    assert response.status_code == 200
    assert response.json()["items"] == []


async def test_列表接口跨站读取__curryxu_com可以读取(
    client: AsyncClient, db_session: AsyncSession
) -> None:
    await _published(db_session, 1)
    first = await client.get(_URL, params={"page_size": 3}, headers={"Origin": _ORIGIN})
    cached = await client.get(
        _URL,
        params={"page_size": 3},
        headers={"Origin": _ORIGIN, "If-None-Match": first.headers["etag"]},
    )

    assert (first.status_code, cached.status_code) == (200, 304)
    for response in (first, cached):
        assert response.headers["access-control-allow-origin"] == _ORIGIN
        assert "Origin" in response.headers["vary"]
        assert "access-control-allow-credentials" not in response.headers


async def test_列表接口跨站读取__其他来源与其他接口不放行(
    client: AsyncClient, db_session: AsyncSession
) -> None:
    await make_post(db_session, "a", published_at=_T)

    other = await client.get(_URL, headers={"Origin": "https://example.com"})
    assert other.status_code == 200
    assert "access-control-allow-origin" not in other.headers
    assert "Origin" in other.headers["vary"]

    for path in (f"{_URL}/a", "/healthz"):
        response = await client.get(path, headers={"Origin": _ORIGIN})
        assert response.status_code == 200, path
        assert "access-control-allow-origin" not in response.headers, path


async def test_列表接口跨站读取__本地联调换一个来源(postgres_url: str) -> None:
    local = "http://localhost:5174"
    settings = Settings(app_env="local", database_url=postgres_url, cors_allow_origin=local)

    async with _configured_client(settings) as ac:
        allowed = await ac.get(_URL, headers={"Origin": local})
        refused = await ac.get(_URL, headers={"Origin": _ORIGIN})

    assert allowed.headers["access-control-allow-origin"] == local
    assert "access-control-allow-origin" not in refused.headers


async def test_列表接口跨站读取__带Cookie不改变结果(
    client: AsyncClient, db_session: AsyncSession
) -> None:
    await _published(db_session, 1)

    plain = await client.get(_URL)
    with_cookie = await client.get(_URL, headers={"Cookie": "cx_access=x; other=y"})

    assert (plain.status_code, with_cookie.status_code) == (200, 200)
    assert plain.content == with_cookie.content
    for response in (plain, with_cookie):
        assert "set-cookie" not in response.headers


@pytest.mark.parametrize("path", ["/api/v1/posts%2F", "/api/v1/posts/a%2F", "/api/v1/posts/"])
async def test_文章地址与旧地址跳转__带斜杠的接口地址是404且不跳转(
    client: AsyncClient, path: str
) -> None:
    """A redirect here would name the address the backend listens on inside the task."""
    response = await client.get(path)

    assert response.status_code == 404
    assert response.headers["content-type"].startswith("application/problem+json")
    assert "location" not in response.headers

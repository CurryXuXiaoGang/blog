from __future__ import annotations

from collections.abc import AsyncGenerator
from datetime import UTC, datetime, timedelta, timezone
from typing import NoReturn
from xml.etree import ElementTree

from httpx import ASGITransport, AsyncClient
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.ext.asyncio import AsyncSession

from app.content.feeds import service
from app.content.models import PostStatus, PostWorkingCopy
from app.content.repositories import set_current_slug
from app.core.db.session import get_session
from tests.integration.admin_client import SITE, build_app
from tests.integration.posts_factory import make_post

_SITEMAP = "/api/v1/sitemap.xml"
_FEED = "/api/v1/feed.xml"
_SHELLS = {
    _SITEMAP: (
        "application/xml; charset=utf-8",
        "{http://www.sitemaps.org/schemas/sitemap/0.9}urlset",
    ),
    _FEED: ("application/atom+xml; charset=utf-8", "{http://www.w3.org/2005/Atom}feed"),
}


async def _conditional_and_head(client: AsyncClient, url: str) -> None:
    content_type, root = _SHELLS[url]

    first = await client.get(url)
    assert first.status_code == 200, first.text
    assert first.headers["content-type"] == content_type
    assert first.headers["cache-control"] == "no-cache"
    assert ElementTree.fromstring(first.content).tag == root
    etag = first.headers["etag"]

    again = await client.get(url, headers={"If-None-Match": etag})
    assert again.status_code == 304
    assert again.content == b""
    assert again.headers["etag"] == etag
    assert again.headers["cache-control"] == "no-cache"

    head = await client.head(url)
    assert head.status_code == 200
    assert head.content == b""
    assert head.headers["etag"] == etag
    assert head.headers["cache-control"] == "no-cache"
    assert head.headers["content-type"] == content_type
    assert head.headers["content-length"] == str(len(first.content))


async def test_站点地图的缓存与限流__条件请求与HEAD(client: AsyncClient) -> None:
    await _conditional_and_head(client, _SITEMAP)


async def test_订阅源的缓存与限流__条件请求与HEAD(client: AsyncClient) -> None:
    await _conditional_and_head(client, _FEED)


async def _use_up_the_minute(client: AsyncClient) -> None:
    """120 requests over both addresses, with 304 and HEAD among them."""
    etags = {url: (await client.get(url)).headers["etag"] for url in _SHELLS}
    for url, etag in etags.items():
        assert (await client.head(url)).status_code == 200
        for _ in range(29):
            assert (await client.get(url)).status_code == 200
            unchanged = await client.get(url, headers={"If-None-Match": etag})
            assert unchanged.status_code == 304


async def test_订阅源的缓存与限流__超过限额(client: AsyncClient) -> None:
    await _assert_refused_after_the_limit(client, _FEED)


async def test_站点地图的缓存与限流__超过限额(client: AsyncClient) -> None:
    await _assert_refused_after_the_limit(client, _SITEMAP)


async def _assert_refused_after_the_limit(client: AsyncClient, url: str) -> None:
    await _use_up_the_minute(client)

    for refused in (await client.get(url), await client.head(url)):
        assert refused.status_code == 429
        assert 1 <= int(refused.headers["retry-after"]) <= 60
        assert refused.headers["cache-control"] == "no-store"
        assert refused.headers["content-type"] == "application/problem+json"

    body = (await client.get(url)).json()
    assert body["code"] == "feed_busy"
    assert 1 <= body["retryAfterSeconds"] <= 60


_NS = "{http://www.sitemaps.org/schemas/sitemap/0.9}"


def _at(day: int, hour: int = 8) -> datetime:
    return datetime(2026, 12, day, hour, tzinfo=UTC)


async def _entries(client: AsyncClient) -> dict[str, str | None]:
    """Each address in the sitemap with its lastmod."""
    response = await client.get(_SITEMAP)
    assert response.status_code == 200, response.text
    urls = ElementTree.fromstring(response.content).findall(f"{_NS}url")
    entries = {url.findtext(f"{_NS}loc", ""): url.findtext(f"{_NS}lastmod") for url in urls}
    assert len(entries) == len(urls)
    # nothing else, so no priority and no changefreq
    assert {child.tag for url in urls for child in url} <= {f"{_NS}loc", f"{_NS}lastmod"}
    return entries


async def test_站点地图__已发布文章与首页(client: AsyncClient, db_session: AsyncSession) -> None:
    # the one updated last was published first: the home page takes the latest update
    await make_post(db_session, "first", published_at=_at(1, 7), updated_at=_at(3))
    await make_post(db_session, "second", published_at=_at(1))

    assert await _entries(client) == {
        f"{SITE}/": "2026-12-03T08:00:00Z",
        f"{SITE}/posts/first/": "2026-12-03T08:00:00Z",
        f"{SITE}/posts/second/": "2026-12-01T08:00:00Z",
    }


async def test_站点地图__草稿下线与未更新的改动(
    client: AsyncClient, db_session: AsyncSession
) -> None:
    post = await make_post(db_session, "as-published", published_at=_at(1))
    await make_post(db_session, "draft", status="draft", published_at=None, updated_at=_at(5))
    await make_post(
        db_session, "gone", status="unpublished", published_at=_at(2), updated_at=_at(6)
    )
    db_session.add(PostWorkingCopy(id=post.id, slug="not-yet-updated"))
    await db_session.commit()

    assert await _entries(client) == {
        f"{SITE}/": "2026-12-01T08:00:00Z",
        f"{SITE}/posts/as-published/": "2026-12-01T08:00:00Z",
    }


async def test_站点地图__改地址与下线后(client: AsyncClient, db_session: AsyncSession) -> None:
    moved = await make_post(db_session, "a", published_at=_at(1))
    withdrawn = await make_post(db_session, "withdrawn", published_at=_at(2))
    assert set(await _entries(client)) == {
        f"{SITE}/",
        f"{SITE}/posts/a/",
        f"{SITE}/posts/withdrawn/",
    }

    await set_current_slug(db_session, moved.id, "b")
    withdrawn.status = PostStatus.UNPUBLISHED
    await db_session.commit()

    assert set(await _entries(client)) == {f"{SITE}/", f"{SITE}/posts/b/"}


async def test_站点地图__没有文章(client: AsyncClient) -> None:
    assert await _entries(client) == {f"{SITE}/": None}


class _UnreadableSession(AsyncSession):
    async def execute(self, *args: object, **kwargs: object) -> NoReturn:
        raise SQLAlchemyError("no database")


async def _unreadable_session() -> AsyncGenerator[AsyncSession]:
    yield _UnreadableSession()


async def test_站点地图__读取数据失败(postgres_url: str) -> None:
    app = build_app(postgres_url)
    app.dependency_overrides[get_session] = _unreadable_session
    transport = ASGITransport(app=app, raise_app_exceptions=False)
    async with (
        app.router.lifespan_context(app),
        AsyncClient(transport=transport, base_url="http://test") as client,
    ):
        response = await client.get(_SITEMAP)

    assert response.status_code >= 500
    assert b"urlset" not in response.content


async def test_站点地图__下线后旧ETag得到200(client: AsyncClient, db_session: AsyncSession) -> None:
    post = await make_post(db_session, "withdrawn", published_at=_at(1))
    etag = (await client.get(_SITEMAP)).headers["etag"]

    post.status = PostStatus.UNPUBLISHED
    await db_session.commit()

    after = await client.get(_SITEMAP, headers={"If-None-Match": etag})
    assert after.status_code == 200
    assert after.headers["etag"] != etag
    assert b"withdrawn" not in after.content


def test_clean_xml__去掉XML不允许的字符() -> None:
    allowed = "a\t\n\r 中\ud7ff\ue000\ufffd\U00010000\U0010ffff"
    refused = "\x00\x08\x0b\x0c\x0e\x1f\ud800\udfff\ufffe\uffff"

    assert service.clean_xml(refused + allowed + refused) == allowed


def test_rfc3339__换算为UTC并去掉秒以下() -> None:
    shanghai = timezone(timedelta(hours=8))
    at = datetime(2026, 12, 1, 7, 30, 5, 999999, tzinfo=shanghai)

    assert service.rfc3339(at) == "2026-11-30T23:30:05Z"

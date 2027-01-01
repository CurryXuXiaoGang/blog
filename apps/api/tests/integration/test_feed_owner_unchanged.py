from __future__ import annotations

from datetime import UTC, datetime
from xml.etree import ElementTree

import httpx
from sqlalchemy.ext.asyncio import AsyncSession

from tests.integration.admin_client import SITE, admin_client, build_app
from tests.integration.posts_factory import make_post, make_profile

_SITEMAP = "{http://www.sitemaps.org/schemas/sitemap/0.9}"


async def _public(postgres_url: str, *, profiles: bool) -> tuple[httpx.Response, ...]:
    app = build_app(postgres_url, author_profiles_enabled=profiles)
    async with admin_client(postgres_url, app=app, cookie=None, origin=None) as reader:
        return (
            await reader.get("/api/v1/feed.xml"),
            await reader.get("/api/v1/posts"),
            await reader.get("/api/v1/sitemap.xml"),
        )


def _entries(sitemap: httpx.Response) -> dict[str, str | None]:
    urls = ElementTree.fromstring(sitemap.content).findall(f"{_SITEMAP}url")
    return {url.findtext(f"{_SITEMAP}loc", ""): url.findtext(f"{_SITEMAP}lastmod") for url in urls}


async def test_线上保持开启作者资料__站长的订阅源与文章地址不变(
    postgres_url: str, db_session: AsyncSession
) -> None:
    """Guard test, passes as written: with the owner publishing as curry, switching on changes no
    feed byte and no post address."""
    await make_profile(db_session, "curry", "curry", user_id=None)
    for day, slug in ((1, "first"), (2, "second")):
        await make_post(db_session, slug, published_at=datetime(2026, 12, day, tzinfo=UTC))

    off_feed, off_posts, off_sitemap = await _public(postgres_url, profiles=False)
    on_feed, on_posts, on_sitemap = await _public(postgres_url, profiles=True)

    assert off_feed.status_code == on_feed.status_code == 200
    assert off_feed.content.count(b"<name>curry</name>") == 2
    assert on_feed.content == off_feed.content
    assert on_feed.headers["etag"] == off_feed.headers["etag"]
    urls = [f"{SITE}/posts/second/", f"{SITE}/posts/first/"]
    assert [item["url"] for item in off_posts.json()["items"]] == urls
    assert [item["url"] for item in on_posts.json()["items"]] == urls
    before, after = _entries(off_sitemap), _entries(on_sitemap)
    assert len(before) == 3
    assert {address: after[address] for address in before} == before
    assert set(after) - set(before) == {f"{SITE}/authors/curry/"}

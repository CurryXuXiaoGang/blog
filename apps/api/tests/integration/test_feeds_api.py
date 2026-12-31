from __future__ import annotations

from xml.etree import ElementTree

from httpx import AsyncClient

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

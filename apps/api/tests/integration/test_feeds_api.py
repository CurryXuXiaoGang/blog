from __future__ import annotations

from collections.abc import AsyncGenerator
from datetime import UTC, datetime
from typing import NoReturn
from xml.etree import ElementTree

import pytest
from httpx import ASGITransport, AsyncClient
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.ext.asyncio import AsyncSession

from app.content.models import PostStatus, PostWorkingCopy
from app.content.repositories import set_current_slug
from app.core.db.session import get_session
from tests.integration.admin_client import SITE, admin_client, build_app
from tests.integration.posts_factory import make_post, make_profile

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
    await _assert_unreadable_is_5xx(postgres_url, _SITEMAP, b"urlset")


async def test_订阅源始终合法__读取数据失败(postgres_url: str) -> None:
    await _assert_unreadable_is_5xx(postgres_url, _FEED, b"<feed")


async def _assert_unreadable_is_5xx(postgres_url: str, address: str, root: bytes) -> None:
    app = build_app(postgres_url)
    app.dependency_overrides[get_session] = _unreadable_session
    transport = ASGITransport(app=app, raise_app_exceptions=False)
    async with (
        app.router.lifespan_context(app),
        AsyncClient(transport=transport, base_url="http://test") as client,
    ):
        response = await client.get(address)

    assert response.status_code >= 500
    assert root not in response.content


async def test_站点地图__下线后旧ETag得到200(client: AsyncClient, db_session: AsyncSession) -> None:
    post = await make_post(db_session, "withdrawn", published_at=_at(1))
    etag = (await client.get(_SITEMAP)).headers["etag"]

    post.status = PostStatus.UNPUBLISHED
    await db_session.commit()

    after = await client.get(_SITEMAP, headers={"If-None-Match": etag})
    assert after.status_code == 200
    assert after.headers["etag"] != etag
    assert b"withdrawn" not in after.content


_A = "{http://www.w3.org/2005/Atom}"
_LANG = "{http://www.w3.org/XML/1998/namespace}lang"


async def _feed(client: AsyncClient) -> ElementTree.Element:
    response = await client.get(_FEED)
    assert response.status_code == 200, response.text
    return ElementTree.fromstring(response.content)


def _titles(feed: ElementTree.Element) -> list[str]:
    return [entry.findtext(f"{_A}title", "") for entry in feed.findall(f"{_A}entry")]


def _links(element: ElementTree.Element) -> dict[str | None, str | None]:
    return {link.get("rel"): link.get("href") for link in element.findall(f"{_A}link")}


async def test_订阅源内容__条目字段(client: AsyncClient, db_session: AsyncSession) -> None:
    post = await make_post(
        db_session,
        "hello",
        title="第一篇",
        summary="这是摘要",
        body="正文内容",
        published_at=_at(1),
        updated_at=_at(3),
    )

    feed = await _feed(client)

    assert feed.get(_LANG) == "zh-CN"
    assert feed.findtext(f"{_A}title") == "curryxu"
    assert feed.findtext(f"{_A}subtitle") == "curryxu 博客 · curryxu blog"
    assert feed.findtext(f"{_A}id") == f"{SITE}/"
    assert feed.findtext(f"{_A}updated") == "2026-12-03T08:00:00Z"
    assert _links(feed) == {"alternate": f"{SITE}/", "self": f"{SITE}/feed.xml"}
    assert feed.find(f"{_A}author") is None
    (entry,) = feed.findall(f"{_A}entry")
    assert entry.findtext(f"{_A}id") == f"urn:uuid:{post.id}"
    assert entry.findtext(f"{_A}title") == "第一篇"
    assert _links(entry) == {"alternate": f"{SITE}/posts/hello/"}
    assert entry.findtext(f"{_A}published") == "2026-12-01T08:00:00Z"
    assert entry.findtext(f"{_A}updated") == "2026-12-03T08:00:00Z"
    summary = entry.find(f"{_A}summary")
    assert summary is not None
    assert (summary.get("type"), summary.text) == ("text", "这是摘要")
    assert entry.findtext(f"{_A}author/{_A}name") == "curry"
    assert entry.find(f"{_A}content") is None
    assert "正文内容" not in (await client.get(_FEED)).text


async def test_订阅源内容__上限20篇(client: AsyncClient, db_session: AsyncSession) -> None:
    for day in range(1, 22):
        # the oldest was updated last: publication orders the entries, the latest update
        # among those listed dates the feed
        await make_post(
            db_session,
            f"post-{day}",
            published_at=_at(day),
            updated_at=_at(30) if day == 1 else _at(day),
        )

    feed = await _feed(client)

    assert _titles(feed) == [f"post-{day}" for day in range(21, 1, -1)]
    assert feed.findtext(f"{_A}updated") == "2026-12-21T08:00:00Z"


async def test_订阅源内容__改地址不产生重复条目(
    client: AsyncClient, db_session: AsyncSession
) -> None:
    post = await make_post(db_session, "a", published_at=_at(1))
    (before,) = (await _feed(client)).findall(f"{_A}entry")

    await set_current_slug(db_session, post.id, "b")
    await db_session.commit()

    (after,) = (await _feed(client)).findall(f"{_A}entry")
    assert after.findtext(f"{_A}id") == before.findtext(f"{_A}id") == f"urn:uuid:{post.id}"
    assert _links(after) == {"alternate": f"{SITE}/posts/b/"}


async def test_条目语言__中英混合(client: AsyncClient, db_session: AsyncSession) -> None:
    await make_post(db_session, "chinese", language="zh", published_at=_at(2))
    await make_post(db_session, "english", language="en", published_at=_at(1))

    entries = (await _feed(client)).findall(f"{_A}entry")

    assert [entry.get(_LANG) for entry in entries] == ["zh-CN", "en"]


async def test_条目语言__与读者的界面语言无关(
    client: AsyncClient, db_session: AsyncSession
) -> None:
    await make_post(db_session, "english", language="en", published_at=_at(1))

    chinese = await client.get(_FEED, headers={"Accept-Language": "zh-CN"})
    english = await client.get(_FEED, headers={"Accept-Language": "en-US"})

    assert b"english" in chinese.content
    assert chinese.content == english.content


async def test_订阅源只含已发布内容__草稿与未更新的改动(
    client: AsyncClient, db_session: AsyncSession
) -> None:
    post = await make_post(db_session, "kept", title="原标题", published_at=_at(1))
    await make_post(db_session, "draft", title="草稿", status="draft", published_at=None)
    db_session.add(PostWorkingCopy(id=post.id, slug="not-yet", title="改过的标题"))
    await db_session.commit()

    feed = await _feed(client)

    assert _titles(feed) == ["原标题"]
    assert _links(feed.findall(f"{_A}entry")[0]) == {"alternate": f"{SITE}/posts/kept/"}


async def test_订阅源只含已发布内容__下线后消失(
    client: AsyncClient, db_session: AsyncSession
) -> None:
    post = await make_post(
        db_session, "withdrawn", title="第一篇", summary="这是摘要", published_at=_at(1)
    )
    first = await client.get(_FEED)
    assert "第一篇" in first.text

    post.status = PostStatus.UNPUBLISHED
    await db_session.commit()

    after = await client.get(_FEED, headers={"If-None-Match": first.headers["etag"]})
    assert after.status_code == 200
    assert after.headers["etag"] != first.headers["etag"]
    for field in (str(post.id), "withdrawn", "第一篇", "这是摘要"):
        assert field not in after.text


async def test_订阅源始终合法__特殊字符(client: AsyncClient, db_session: AsyncSession) -> None:
    await make_post(
        db_session,
        "special",
        title='"A<B & C"\ufffe\n第二行',
        summary="A<B\uffff\x0b & C",
        published_at=_at(1),
    )

    (entry,) = (await _feed(client)).findall(f"{_A}entry")

    assert entry.findtext(f"{_A}title") == '"A<B & C"\n第二行'
    assert entry.findtext(f"{_A}summary") == "A<B & C"


async def test_订阅源始终合法__没有文章(client: AsyncClient) -> None:
    feed = await _feed(client)

    assert feed.findall(f"{_A}entry") == []
    assert feed.findtext(f"{_A}updated") == "1970-01-01T00:00:00Z"


# the account ids of the two other authors: neither file may ever hold one
_LINYI = "account-linyi-7c1e"
_DRAFTER = "account-drafter-93bd"


def _authors(feed: ElementTree.Element) -> dict[str, str]:
    """Each entry's title with the name of its author, which is all an author element holds."""
    found = {}
    for entry in feed.findall(f"{_A}entry"):
        (author,) = entry.findall(f"{_A}author")
        assert [child.tag for child in author] == [f"{_A}name"]
        found[entry.findtext(f"{_A}title", "")] = author.findtext(f"{_A}name", "")
    return found


async def _two_authors(session: AsyncSession) -> None:
    """The site owner and 林一, one published post each."""
    await make_profile(session, "curry", "站长笔名", user_id=None)
    await make_profile(session, "linyi", "林一", user_id=_LINYI)
    await make_post(session, "owners", published_at=_at(1), updated_at=_at(2))
    await make_post(session, "linyis", published_at=_at(3), updated_at=_at(4), user_id=_LINYI)


async def test_订阅源内容__别的作者的条目(reader: AsyncClient, db_session: AsyncSession) -> None:
    await _two_authors(db_session)

    assert _authors(await _feed(reader)) == {"linyis": "林一", "owners": "站长笔名"}
    assert _LINYI not in (await reader.get(_FEED)).text


async def test_订阅源内容__归属账号没有资料(reader: AsyncClient, db_session: AsyncSession) -> None:
    await make_post(db_session, "orphan", published_at=_at(1), user_id=_LINYI)

    assert _authors(await _feed(reader)) == {"orphan": "未署名 · Unsigned"}
    assert _LINYI not in (await reader.get(_FEED)).text


async def test_订阅源内容__开关关闭(client: AsyncClient, db_session: AsyncSession) -> None:
    await _two_authors(db_session)

    assert _authors(await _feed(client)) == {"linyis": "未署名 · Unsigned", "owners": "curry"}
    text = (await client.get(_FEED)).text
    for hidden in ("林一", "站长笔名", _LINYI):
        assert hidden not in text


@pytest.mark.parametrize(
    ("name", "shown"),
    [("A&B <i> \"q\" 'a' 🎉\ufffe", "A&B <i> \"q\" 'a' 🎉"), ("\ufffe", "未署名 · Unsigned")],
)
async def test_订阅源内容__笔名含标记字符(
    reader: AsyncClient, db_session: AsyncSession, name: str, shown: str
) -> None:
    await make_profile(db_session, "linyi", name, user_id=_LINYI)
    await make_post(db_session, "marked", published_at=_at(1), user_id=_LINYI)

    assert _authors(await _feed(reader)) == {"marked": shown}
    assert _LINYI not in (await reader.get(_FEED)).text


async def test_订阅源内容__改笔名后(reader: AsyncClient, db_session: AsyncSession) -> None:
    await make_profile(db_session, "curry", "旧笔名", user_id=None)
    post = await make_post(db_session, "kept", published_at=_at(1))
    first = await reader.get(_FEED)

    await make_profile(db_session, "curry", "新笔名", user_id=None)

    after = await reader.get(_FEED, headers={"If-None-Match": first.headers["etag"]})
    assert after.status_code == 200
    assert after.headers["etag"] != first.headers["etag"]
    feed = ElementTree.fromstring(after.content)
    assert feed.findtext(f"{_A}entry/{_A}id") == f"urn:uuid:{post.id}"
    assert _authors(feed) == {"kept": "新笔名"}


async def test_站点地图__作者主页(reader: AsyncClient, db_session: AsyncSession) -> None:
    await _two_authors(db_session)
    await make_profile(db_session, "drafter", "乙", user_id=_DRAFTER)
    await make_post(db_session, "draft", status="draft", published_at=None, user_id=_DRAFTER)
    # published before "linyis" but updated after it: the page takes the latest update
    await make_post(db_session, "older", published_at=_at(2), updated_at=_at(9), user_id=_LINYI)
    await make_post(db_session, "orphan", published_at=_at(1, 7), user_id="account-orphan-51aa")

    assert await _entries(reader) == {
        f"{SITE}/": "2026-12-09T08:00:00Z",
        f"{SITE}/posts/owners/": "2026-12-02T08:00:00Z",
        f"{SITE}/posts/linyis/": "2026-12-04T08:00:00Z",
        f"{SITE}/posts/older/": "2026-12-09T08:00:00Z",
        f"{SITE}/posts/orphan/": "2026-12-01T07:00:00Z",
        f"{SITE}/authors/curry/": "2026-12-02T08:00:00Z",
        f"{SITE}/authors/linyi/": "2026-12-09T08:00:00Z",
    }
    assert "account-" not in (await reader.get(_SITEMAP)).text


async def test_站点地图__作者主页_开关关闭(client: AsyncClient, db_session: AsyncSession) -> None:
    await _two_authors(db_session)

    assert await _entries(client) == {
        f"{SITE}/": "2026-12-04T08:00:00Z",
        f"{SITE}/posts/owners/": "2026-12-02T08:00:00Z",
        f"{SITE}/posts/linyis/": "2026-12-04T08:00:00Z",
    }
    assert _LINYI not in (await client.get(_SITEMAP)).text


async def test_站点地图__作者最后一篇下线后(reader: AsyncClient, db_session: AsyncSession) -> None:
    await make_profile(db_session, "curry", "站长笔名", user_id=None)
    await make_profile(db_session, "linyi", "林一", user_id=_LINYI)
    await make_post(db_session, "owners", published_at=_at(1))
    post = await make_post(db_session, "only", published_at=_at(2), user_id=_LINYI)
    assert f"{SITE}/authors/linyi/" in await _entries(reader)

    post.status = PostStatus.UNPUBLISHED
    await db_session.commit()

    assert set(await _entries(reader)) == {
        f"{SITE}/",
        f"{SITE}/posts/owners/",
        f"{SITE}/authors/curry/",
    }
    assert _LINYI not in (await reader.get(_SITEMAP)).text


@pytest.mark.parametrize("profiles", [True, False])
async def test_匿名文章的署名__订阅源写已注销的作者(
    postgres_url: str, db_session: AsyncSession, profiles: bool
) -> None:
    await make_post(db_session, "left", published_at=_at(1), user_id="departed")
    app = build_app(postgres_url, author_profiles_enabled=profiles)

    async with admin_client(postgres_url, app=app, cookie=None, origin=None) as anonymous:
        assert _authors(await _feed(anonymous)) == {"left": "已注销的作者 · Former author"}


@pytest.mark.parametrize(
    ("profiles", "pen_name", "shown"),
    [
        (False, "站长笔名", "curry"),
        (True, "站长笔名", "站长笔名"),
        (True, None, "curryxu"),
        (True, "\ufffe", "curryxu"),
    ],
)
async def test_订阅源内容__站长的条目不变(
    postgres_url: str,
    db_session: AsyncSession,
    profiles: bool,
    pen_name: str | None,
    shown: str,
) -> None:
    if pen_name is not None:
        await make_profile(db_session, "curry", pen_name, user_id=None)
    post = await make_post(
        db_session,
        "owners",
        title="第一篇",
        summary="这是摘要",
        published_at=_at(1),
        updated_at=_at(3),
    )
    app = build_app(postgres_url, author_profiles_enabled=profiles)

    async with admin_client(postgres_url, app=app, cookie=None, origin=None) as anonymous:
        content = (await anonymous.get(_FEED)).content

    entry = (
        f'<entry xml:lang="zh-CN"><id>urn:uuid:{post.id}</id><title>第一篇</title>'
        f'<link rel="alternate" href="{SITE}/posts/owners/" />'
        "<published>2026-12-01T08:00:00Z</published><updated>2026-12-03T08:00:00Z</updated>"
        f'<summary type="text">这是摘要</summary><author><name>{shown}</name></author></entry>'
    )
    assert entry.encode() in content


@pytest.mark.parametrize(
    ("profiles", "user_id", "shown"),
    [
        (False, None, "curry"),
        (False, _LINYI, "未署名 · Unsigned"),
        (False, _DRAFTER, "未署名 · Unsigned"),
        (False, "departed", "已注销的作者 · Former author"),
        (True, None, "站长笔名"),
        (True, _LINYI, "林一"),
        (True, _DRAFTER, "未署名 · Unsigned"),
        (True, "departed", "已注销的作者 · Former author"),
    ],
)
async def test_订阅源内容__作者名(
    postgres_url: str,
    db_session: AsyncSession,
    profiles: bool,
    user_id: str | None,
    shown: str,
) -> None:
    # the owner and 林一 have a profile, the drafter and whoever left have none
    await make_profile(db_session, "curry", "站长笔名", user_id=None)
    await make_profile(db_session, "linyi", "林一", user_id=_LINYI)
    await make_post(db_session, "one", published_at=_at(1), user_id=user_id)
    app = build_app(postgres_url, author_profiles_enabled=profiles)

    async with admin_client(postgres_url, app=app, cookie=None, origin=None) as anonymous:
        assert _authors(await _feed(anonymous)) == {"one": shown}


@pytest.mark.parametrize("open_writing", [False, True])
async def test_订阅源里的固定文字中英文写在一起__副标题(
    postgres_url: str, db_session: AsyncSession, open_writing: bool
) -> None:
    app = build_app(postgres_url, open_writing=open_writing)

    async with admin_client(postgres_url, app=app, cookie=None, origin=None) as anonymous:
        response = await anonymous.get(_FEED)

    feed = ElementTree.fromstring(response.content)
    assert feed.findtext(f"{_A}subtitle") == "curryxu 博客 · curryxu blog"
    assert "curry 的博客" not in response.text


@pytest.mark.parametrize("open_writing", [False, True])
async def test_订阅源里的固定文字中英文写在一起__已订阅的人不会重新收到旧文章(
    postgres_url: str, db_session: AsyncSession, open_writing: bool
) -> None:
    posts = []
    for day, slug, owner in ((3, "owners", None), (2, "bare", _LINYI), (1, "kept", "departed")):
        post = await make_post(
            db_session,
            slug,
            title=f"标题 {slug}",
            summary=f"摘要 {slug}",
            published_at=_at(day),
            updated_at=_at(day + 10),
            user_id=owner,
        )
        posts.append((post.id, slug, day))
    app = build_app(postgres_url, open_writing=open_writing)

    async with admin_client(postgres_url, app=app, cookie=None, origin=None) as anonymous:
        content = (await anonymous.get(_FEED)).content

    # everything but the two worded authors is byte for byte what it was before the new words
    owner_name = "curryxu" if open_writing else "curry"
    names = {
        "owners": owner_name,
        "bare": "未署名 · Unsigned",
        "kept": "已注销的作者 · Former author",
    }
    expected = "".join(
        f'<entry xml:lang="zh-CN"><id>urn:uuid:{post_id}</id><title>标题 {slug}</title>'
        f'<link rel="alternate" href="{SITE}/posts/{slug}/" />'
        f"<published>2026-12-0{day}T08:00:00Z</published>"
        f"<updated>2026-12-{day + 10}T08:00:00Z</updated>"
        f'<summary type="text">摘要 {slug}</summary>'
        f"<author><name>{names[slug]}</name></author></entry>"
        for post_id, slug, day in posts
    )
    assert f"{expected}</feed>".encode() in content

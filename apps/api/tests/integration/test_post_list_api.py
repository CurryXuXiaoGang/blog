from __future__ import annotations

import uuid
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from datetime import UTC, datetime, timedelta
from typing import Any

import pytest
from httpx import ASGITransport, AsyncClient
from sqlalchemy import event, text
from sqlalchemy.ext.asyncio import AsyncSession

from app.content import services
from app.content.interactions.models import PostFavorite, PostLike, PostViewCount
from app.content.models import Post, PostStatus
from app.core.config import Settings
from app.main import create_app
from tests.integration.admin_client import (
    AUTHOR,
    WRITER,
    WRITER_B,
    add_writer,
    admin_client,
    build_app,
    same_app_client,
    seen_of,
)
from tests.integration.posts_factory import make_post, make_profile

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
        "author": None,
        "summary": "摘要",
        "coverImageUrl": None,
        "url": "https://blog.curryxu.com/posts/p5/",
        "publishedAt": "2026-01-06T08:00:00Z",
        "updatedAt": "2026-01-06T08:00:00Z",
        "readingMinutes": 1,
        "language": "zh",
        "tags": [],
        "views": None,
        "likes": None,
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
        db_session,
        page=1,
        page_size=10,
        public_site_url="https://blog.curryxu.com",
        with_authors=False,
        with_views=False,
        with_likes=False,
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


# The language filter (add-post-language design D15).


async def _bilingual(session: AsyncSession) -> None:
    """zh1..zh3 and en1..en3, alternating; zh3 and en3 are a month later than the others.
    zh1, en1, zh3 and en3 carry 「示例」."""
    for n in (1, 2, 3):
        for offset, language in enumerate(("zh", "en")):
            await make_post(
                session,
                f"{language}{n}",
                published_at=_T + timedelta(days=31 if n == 3 else n, hours=offset),
                tags=["示例"] if n != 2 else [],
                language=language,
            )


async def _listed(client: AsyncClient, **params: str | int) -> tuple[list[str], int]:
    response = await client.get(_URL, params=params)
    assert response.status_code == 200, response.text
    body = response.json()
    return [item["slug"] for item in body["items"]], body["total"]


async def test_公开接口给出文章语言__按语言筛列表(
    client: AsyncClient, db_session: AsyncSession
) -> None:
    await _bilingual(db_session)

    for language in ("zh", "en"):
        first = await _listed(client, language=language, page_size=2)
        second = await _listed(client, language=language, page_size=2, page=2)
        assert first == ([f"{language}3", f"{language}2"], 3)
        assert second == ([f"{language}1"], 3)
    assert await _listed(client, page_size=2) == (["en3", "zh3"], 6)
    assert await _listed(client, language="en", tag="示例") == (["en3", "en1"], 2)
    assert await _listed(client, language="en", month="2026-01") == (["en2", "en1"], 2)
    assert await _listed(client, language="en", tag="示例", month="2026-01") == (["en1"], 1)


@pytest.mark.parametrize(
    "query",
    [
        "language=fr",
        "language=EN",
        "language=",
        "language=en&language=en",
        "language=en&language=zh",
        "language=fr&language=en",
    ],
)
async def test_公开接口给出文章语言__按语言筛列表_不合法的值是400(
    client: AsyncClient, query: str
) -> None:
    response = await client.get(f"{_URL}?{query}")

    assert response.status_code == 400, response.text
    assert response.headers["content-type"].startswith("application/problem+json")
    assert response.json()["detail"].startswith("query.language: ")


async def test_公开接口给出文章语言__按语言筛列表_缓存与跨源照常(
    client: AsyncClient, db_session: AsyncSession
) -> None:
    await _bilingual(db_session)
    params = {"language": "en"}

    first = await client.get(_URL, params=params, headers={"Origin": _ORIGIN})
    cached = await client.get(
        _URL, params=params, headers={"Origin": _ORIGIN, "If-None-Match": first.headers["etag"]}
    )
    other = await client.get(_URL, params=params, headers={"Origin": "https://example.com"})

    assert (first.status_code, cached.status_code) == (200, 304)
    assert first.headers["cache-control"] == "no-cache"
    assert first.headers["access-control-allow-origin"] == _ORIGIN
    assert "access-control-allow-origin" not in other.headers


async def test_公开接口给出文章语言__筛选只认已发布版本(postgres_url: str) -> None:
    post_id = str(uuid.uuid4())
    address = f"/api/v1/admin/posts/{post_id}"
    content = {"slug": "a", "title": "标题", "summary": "摘要", "bodyMarkdown": "正文"}
    async with admin_client(postgres_url) as client:
        await client.post("/api/v1/admin/posts", json={"id": post_id, **content})
        published = await client.post(f"{address}/publish", json={"version": 1})
        saved = await client.put(
            address, json={"version": published.json()["version"], **content, "language": "en"}
        )
        assert saved.status_code == 200, saved.text
        assert await _listed(client, language="en") == ([], 0)
        assert await _listed(client, language="zh") == (["a"], 1)

        updated = await client.post(f"{address}/publish", json={"version": saved.json()["version"]})

        assert updated.status_code == 200, updated.text
        assert await _listed(client, language="en") == (["a"], 1)
        assert await _listed(client, language="zh") == ([], 0)


async def _two_writers(session: AsyncSession) -> None:
    """The owner, a writer with a profile (two published posts) and one without any."""
    await make_profile(session, "curry", "curry", user_id=None)
    await make_profile(session, "linyi", "林一", user_id=WRITER)
    for day, (slug, owner) in enumerate(
        (("own", None), ("jia-1", WRITER), ("none", WRITER_B), ("jia-2", WRITER)), start=1
    ):
        await make_post(session, slug, published_at=_T + timedelta(days=day), user_id=owner)
    await make_post(session, "jia-draft", status="draft", published_at=None, user_id=WRITER)


_LINYI = {"name": "林一", "handle": "linyi", "departed": False}


async def test_首页最新文章列表__署名(reader: AsyncClient, db_session: AsyncSession) -> None:
    await _two_writers(db_session)

    response = await reader.get(_URL)
    body = response.json()

    assert WRITER not in response.text
    assert body["total"] == 4
    assert [(item["slug"], item["author"]) for item in body["items"]] == [
        ("jia-2", _LINYI),
        ("none", None),
        ("jia-1", _LINYI),
        ("own", {"name": "curry", "handle": "curry", "departed": False}),
    ]


async def test_首页最新文章列表__没有资料的归属(
    reader: AsyncClient, db_session: AsyncSession
) -> None:
    await make_post(db_session, "none", published_at=_T, user_id=WRITER_B)

    response = await reader.get(_URL)

    assert response.json()["items"][0]["author"] is None
    assert WRITER_B not in response.text


async def test_作者主页__只列本人已发布的文章(
    reader: AsyncClient, db_session: AsyncSession
) -> None:
    await _two_writers(db_session)

    linyi = (await reader.get(_URL, params={"author": "linyi", "page_size": 1})).json()
    owner = (await reader.get(_URL, params={"author": "curry"})).json()

    assert (linyi["total"], [item["slug"] for item in linyi["items"]]) == (2, ["jia-2"])
    assert (owner["total"], [item["slug"] for item in owner["items"]]) == (1, ["own"])


@pytest.mark.parametrize("handle", ["nobody", "LINYI", "", "a\x00b", "x" * 31])
async def test_公开文章列表接口__按作者筛选未知地址(
    reader: AsyncClient, db_session: AsyncSession, handle: str
) -> None:
    await _two_writers(db_session)

    response = await reader.get(_URL, params={"author": handle})

    assert response.status_code == 200
    assert (response.json()["items"], response.json()["total"]) == ([], 0)


@pytest.mark.parametrize("handle", ["curry", "linyi", "nobody", "", "a\x00b"])
async def test_作者资料功能开关__关闭时按作者筛选得空列表(
    client: AsyncClient, db_session: AsyncSession, handle: str
) -> None:
    await _two_writers(db_session)

    response = await client.get(_URL, params={"author": handle})

    assert response.status_code == 200
    assert (response.json()["items"], response.json()["total"]) == ([], 0)


async def test_作者资料功能开关__关闭时列表不署名(
    client: AsyncClient, db_session: AsyncSession
) -> None:
    await _two_writers(db_session)

    body = (await client.get(_URL)).json()

    assert [item["author"] for item in body["items"]] == [None] * 4


# Tags, views and likes in the list (add-list-details).


def _switches(postgres_url: str, *, views: bool, likes: bool) -> Settings:
    return Settings(
        app_env="local",
        database_url=postgres_url,
        view_count_enabled=views,
        reactions_enabled=likes,
    )


async def _counted(session: AsyncSession, post: Post, *, views: int, likes: int) -> None:
    session.add(PostViewCount(post_id=post.id, views=views))
    session.add_all(PostLike(post_id=post.id, user_id=f"account-{n}") for n in range(likes))
    await session.commit()


def _numbers(body: dict[str, Any]) -> list[tuple[Any, ...]]:
    return [(i["slug"], i["title"], i["tags"], i["views"], i["likes"]) for i in body["items"]]


async def _jia_and_yi(session: AsyncSession) -> None:
    """jia, the newer, is tagged, read, liked and once favorited; yi has nothing."""
    await make_post(session, "yi", published_at=_T)
    jia = await make_post(
        session, "jia", published_at=_T + timedelta(days=1), tags=["软件", "树莓派"]
    )
    session.add(PostFavorite(post_id=jia.id, user_id="account-favorite"))
    await _counted(session, jia, views=1204, likes=46)


async def test_公开文章列表接口__标签与数字(postgres_url: str, db_session: AsyncSession) -> None:
    await _jia_and_yi(db_session)

    async with _configured_client(_switches(postgres_url, views=True, likes=True)) as ac:
        response = await ac.get(_URL)

    assert _numbers(response.json()) == [
        ("jia", "jia", ["软件", "树莓派"], 1204, 46),
        ("yi", "yi", [], 0, 0),
    ]
    assert all("favorites" not in item for item in response.json()["items"])
    assert "account-" not in response.text


@pytest.mark.parametrize(
    ("views", "likes", "expected"),
    [(False, True, [(None, 46), (None, 0)]), (True, False, [(1204, None), (0, None)])],
)
async def test_公开文章列表接口__开关关着(
    postgres_url: str,
    db_session: AsyncSession,
    views: bool,
    likes: bool,
    expected: list[tuple[int | None, int | None]],
) -> None:
    await _jia_and_yi(db_session)

    async with _configured_client(_switches(postgres_url, views=views, likes=likes)) as ac:
        body = (await ac.get(_URL)).json()

    assert [(item["views"], item["likes"]) for item in body["items"]] == expected


async def test_公开文章列表接口__一次查出(postgres_url: str, db_session: AsyncSession) -> None:
    async def add(first: int, last: int) -> None:
        for n in range(first, last + 1):
            post = await make_post(db_session, f"p{n}", published_at=_T + timedelta(days=n))
            await _counted(db_session, post, views=n, likes=1)

    app = create_app(settings=_switches(postgres_url, views=True, likes=True))
    statements: list[str] = []
    async with (
        app.router.lifespan_context(app),
        AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as ac,
    ):
        engine = app.state.session_factory.kw["bind"].sync_engine
        event.listen(
            engine, "before_cursor_execute", lambda _c, _cur, sql, *_: statements.append(sql)
        )

        async def asked(expected: int) -> int:
            statements.clear()
            response = await ac.get(_URL, params={"page_size": 50})
            assert len(response.json()["items"]) == expected
            return len(statements)

        await add(1, 10)
        ten = await asked(10)
        await add(11, 50)
        fifty = await asked(50)

    assert ten == fifty > 0


@pytest.mark.parametrize("on", [True, False], ids=["开关开着", "开关关着"])
async def test_公开文章列表接口__没公开的标题标签与数字都不出现(
    postgres_url: str, db_session: AsyncSession, on: bool
) -> None:
    """A draft, a post taken down and a change that waits for review, each read and liked."""
    await add_writer(db_session, WRITER)
    await make_profile(db_session, "jia", "甲", user_id=WRITER)
    for slug, status, published_at in (
        ("draft-slug", PostStatus.DRAFT, None),
        ("gone-slug", PostStatus.UNPUBLISHED, _T),
    ):
        hidden = await make_post(
            db_session,
            slug,
            status=status,
            published_at=published_at,
            title=f"hidden {slug}",
            tags=[f"tag-{slug}"],
            user_id=WRITER,
        )
        await _counted(db_session, hidden, views=7777, likes=3)
    # open writing in both cases: a listed writer writes only then (add-open-writing D22)
    app = build_app(postgres_url, open_writing=True, view_count_enabled=on, reactions_enabled=on)
    posts, post_id = "/api/v1/admin/posts", str(uuid.uuid4())
    old = {
        "slug": "shown",
        "title": "approved title",
        "summary": "摘要",
        "bodyMarkdown": "正文",
        "tags": ["approved-tag"],
    }
    new = old | {"title": "waiting title", "tags": ["waiting-tag"]}

    async with (
        admin_client(postgres_url, app=app, sub=WRITER) as writer,
        same_app_client(app, sub=AUTHOR) as owner,
        same_app_client(app, sub=None) as anonymous,
    ):
        draft = await writer.post(posts, json={"id": post_id, **old})
        sent = await writer.post(
            f"{posts}/{post_id}/submit", json={"version": draft.json()["version"]}
        )
        assert sent.status_code == 200, sent.text
        (waiting,) = (await owner.get("/api/v1/admin/reviews")).json()["items"]
        approved = await owner.post(
            f"/api/v1/admin/reviews/{waiting['submissionId']}/approve",
            json={"profileSeen": seen_of("jia", "甲")},
        )
        assert approved.status_code == 200, approved.text
        shown = await db_session.get_one(Post, uuid.UUID(post_id))
        await _counted(db_session, shown, views=12, likes=2)
        current = (await writer.get(f"{posts}/{post_id}")).json()["version"]
        saved = await writer.put(f"{posts}/{post_id}", json=new | {"version": current})
        assert saved.status_code == 200, saved.text
        sent = await writer.post(
            f"{posts}/{post_id}/submit", json={"version": saved.json()["version"]}
        )
        assert sent.status_code == 200, sent.text
        response = await anonymous.get(_URL)

    numbers = (12, 2) if on else (None, None)
    assert response.json()["total"] == 1
    assert _numbers(response.json()) == [("shown", "approved title", ["approved-tag"], *numbers)]
    for unseen in (
        "hidden ",
        "waiting",
        "tag-draft",
        "tag-gone",
        "draft-slug",
        "gone-slug",
    ):
        assert unseen not in response.text, unseen


async def test_公开文章列表接口__curryxu_com读的名字与默认次序(
    reader: AsyncClient, db_session: AsyncSession
) -> None:
    """Guard test, passes as written: the home page of curryxu.com reads these."""
    await _two_writers(db_session)

    everyone = (await reader.get(_URL)).json()
    asked: dict[str, str | int] = {"language": "zh", "page_size": 1, "author": "linyi"}
    one = (await reader.get(_URL, params=asked)).json()

    assert [item["slug"] for item in everyone["items"]] == ["jia-2", "none", "jia-1", "own"]
    (item,) = one["items"]
    assert {"title", "summary", "url", "publishedAt", "language", "author"} <= item.keys()
    assert (item["title"], item["author"]["handle"], one["total"]) == ("jia-2", "linyi", 2)

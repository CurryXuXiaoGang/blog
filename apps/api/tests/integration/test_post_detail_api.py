from __future__ import annotations

import json
import uuid
from datetime import UTC, datetime, timedelta

import pytest
from httpx import AsyncClient
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from app.content import repositories
from app.content.interactions.models import PostFavorite, PostLike, PostViewCount
from app.content.models import PostStatus
from tests.integration.admin_client import AUTHOR, WRITER, WRITER_B, admin_client, build_app
from tests.integration.posts_factory import make_post, make_profile

_URL = "/api/v1/posts"
_T = datetime(2026, 1, 1, 8, 0, tzinfo=UTC)


async def test_公开文章详情接口__读取与缓存(client: AsyncClient, db_session: AsyncSession) -> None:
    body = "汉" * 600 + " word" * 200
    await make_post(db_session, "a", published_at=_T, title="标题", body=body)

    first = await client.get(f"{_URL}/a")

    assert first.status_code == 200
    assert first.json() == {
        "slug": "a",
        "title": "标题",
        "summary": "摘要",
        "coverImageUrl": None,
        "url": "https://blog.curryxu.com/posts/a/",
        "publishedAt": "2026-01-01T08:00:00Z",
        "updatedAt": "2026-01-01T08:00:00Z",
        "readingMinutes": 3,
        "language": "zh",
        "author": None,
        "bodyMarkdown": body,
        "previous": None,
        "next": None,
        "tags": [],
        "views": None,
        "likes": None,
    }
    assert first.headers["cache-control"] == "no-cache"
    etag = first.headers["etag"]

    cached = await client.get(f"{_URL}/a", headers={"If-None-Match": etag})

    assert cached.status_code == 304
    assert cached.content == b""
    assert cached.headers["etag"] == etag
    assert cached.headers["cache-control"] == "no-cache"


async def test_公开文章详情接口__下线后立即生效(
    client: AsyncClient, db_session: AsyncSession
) -> None:
    post = await make_post(db_session, "a", published_at=_T)
    etag = (await client.get(f"{_URL}/a")).headers["etag"]

    post.status = PostStatus.UNPUBLISHED
    await db_session.commit()
    response = await client.get(f"{_URL}/a", headers={"If-None-Match": etag})

    assert response.status_code == 404
    assert response.headers["content-type"].startswith("application/problem+json")
    assert response.headers["cache-control"] == "no-store"


async def test_公开文章详情接口__旧地址301(client: AsyncClient, db_session: AsyncSession) -> None:
    await make_post(db_session, "c", published_at=_T, old_slugs=("a", "b"))

    for old in ("a", "b"):
        response = await client.get(f"{_URL}/{old}")

        assert response.status_code == 301, old
        assert response.headers["location"] == f"{_URL}/c"
        assert response.headers["cache-control"] == "no-cache"


async def test_草稿与下线文章永不对外__直接访问与旧地址都是404(
    client: AsyncClient, db_session: AsyncSession
) -> None:
    await make_post(
        db_session, "gone", status=PostStatus.UNPUBLISHED, published_at=_T, old_slugs=("older",)
    )
    await make_post(
        db_session, "wip", status=PostStatus.DRAFT, published_at=None, old_slugs=("wip-old",)
    )
    missing = await client.get(f"{_URL}/never-existed")
    assert missing.status_code == 404

    for slug in ("gone", "older", "wip", "wip-old"):
        response = await client.get(f"{_URL}/{slug}")

        assert response.status_code == 404, slug
        assert response.content == missing.content, slug
        assert response.headers["content-type"] == missing.headers["content-type"]
        assert response.headers["cache-control"] == "no-store"
        assert "location" not in response.headers


async def test_公开文章详情接口__不合法的slug是404(client: AsyncClient) -> None:
    missing = await client.get(f"{_URL}/never-existed")

    # PostgreSQL text cannot hold NUL, so it must never reach the query
    for slug in ("%00", "A_B", "a" * 101):
        response = await client.get(f"{_URL}/{slug}")

        assert response.status_code == 404, slug
        assert response.content == missing.content, slug


async def test_草稿与下线文章永不对外__列表与上下篇里没有未公开文章(
    client: AsyncClient, db_session: AsyncSession
) -> None:
    await make_post(db_session, "jia", published_at=_T, title="甲")
    await make_post(
        db_session, "yi", status=PostStatus.DRAFT, published_at=_T + timedelta(days=1), title="乙"
    )
    await make_post(
        db_session,
        "bing",
        status=PostStatus.UNPUBLISHED,
        published_at=_T + timedelta(days=2),
        title="丙",
    )
    await make_post(db_session, "ding", published_at=_T + timedelta(days=3), title="丁")

    listed = (await client.get(_URL)).json()
    first = (await client.get(f"{_URL}/jia")).json()
    last = (await client.get(f"{_URL}/ding")).json()

    assert [item["slug"] for item in listed["items"]] == ["ding", "jia"]
    assert first["next"] == {"slug": "ding", "title": "丁", "language": "zh"}
    assert last["previous"] == {"slug": "jia", "title": "甲", "language": "zh"}


async def test_上一篇与下一篇__中间一篇与最新一篇(
    client: AsyncClient, db_session: AsyncSession
) -> None:
    await make_post(db_session, "jia", published_at=_T, title="甲")
    await make_post(db_session, "yi", published_at=_T + timedelta(days=1), title="乙")
    await make_post(
        db_session, "bing", published_at=_T + timedelta(days=2), title="丙", old_slugs=("old",)
    )

    middle = (await client.get(f"{_URL}/yi")).json()
    newest = (await client.get(f"{_URL}/bing")).json()

    assert middle["previous"] == {"slug": "jia", "title": "甲", "language": "zh"}
    assert middle["next"] == {"slug": "bing", "title": "丙", "language": "zh"}
    assert newest["previous"] == {"slug": "yi", "title": "乙", "language": "zh"}
    assert newest["next"] is None


async def test_上一篇与下一篇__发布时间相同时按列表顺序串起来(
    client: AsyncClient, db_session: AsyncSession
) -> None:
    for n in range(3):
        await make_post(db_session, f"same{n}", published_at=_T)
    newest_first = [item["slug"] for item in (await client.get(_URL)).json()["items"]]

    details = [(await client.get(f"{_URL}/{slug}")).json() for slug in newest_first]

    assert [d["previous"] and d["previous"]["slug"] for d in details] == [*newest_first[1:], None]
    assert [d["next"] and d["next"]["slug"] for d in details] == [None, *newest_first[:-1]]


async def test_草稿与下线文章永不对外__对外接口不能写入(
    client: AsyncClient, db_session: AsyncSession
) -> None:
    await make_post(db_session, "a", published_at=_T, title="标题")
    before = (await client.get(f"{_URL}/a")).content

    put = await client.put(f"{_URL}/a", json={"title": "x"})
    delete = await client.delete(f"{_URL}/a")

    assert (put.status_code, delete.status_code) == (405, 405)
    assert (await client.get(f"{_URL}/a")).content == before


async def test_公开文章详情接口__标签按作者的顺序(
    client: AsyncClient, db_session: AsyncSession
) -> None:
    await make_post(db_session, "a", published_at=_T, tags=["示例", "机器 学习", "API"])

    response = await client.get(f"{_URL}/a")

    assert response.json()["tags"] == ["示例", "机器 学习", "API"]


async def test_公开文章详情接口__保存了新标签但没更新时仍是线上标签(postgres_url: str) -> None:
    post_id = str(uuid.uuid4())
    content = {"slug": "a", "title": "标题", "summary": "摘要", "bodyMarkdown": "正文"}
    async with admin_client(postgres_url) as client:
        await client.post("/api/v1/admin/posts", json={"id": post_id, **content, "tags": ["旧"]})
        published = await client.post(f"/api/v1/admin/posts/{post_id}/publish", json={"version": 1})
        saved = await client.put(
            f"/api/v1/admin/posts/{post_id}",
            json={"version": published.json()["version"], **content, "tags": ["新"]},
        )
        public = await client.get(f"{_URL}/a")

    assert (saved.status_code, saved.json()["tags"]) == (200, ["新"]), saved.text
    assert public.json()["tags"] == ["旧"]
    assert "新" not in public.text


async def test_公开接口给出文章语言__四处接口(
    client: AsyncClient, db_session: AsyncSession
) -> None:
    # related posts need a third one that has nothing in common with the two
    await make_post(
        db_session, "cook", published_at=_T - timedelta(days=1), title="红烧肉", summary="做饭"
    )
    await make_post(db_session, "jia", published_at=_T, title="数据库缓存入门")
    await make_post(
        db_session,
        "yi",
        published_at=_T + timedelta(days=1),
        title="数据库缓存 notes",
        language="en",
    )

    listed = (await client.get(_URL)).json()["items"]
    detail = (await client.get(f"{_URL}/yi")).json()
    found = (await client.get("/api/v1/search", params={"q": "缓存"})).json()["items"]
    related = (await client.get(f"{_URL}/jia/related")).json()["items"]

    languages = {item["slug"]: item["language"] for item in listed}
    assert languages == {"cook": "zh", "jia": "zh", "yi": "en"}
    assert (detail["language"], detail["previous"]["language"]) == ("en", "zh")
    assert {item["slug"]: item["language"] for item in found} == {"jia": "zh", "yi": "en"}
    assert [(item["slug"], item["language"]) for item in related] == [("yi", "en")]
    assert (await client.get(f"{_URL}/jia")).json()["next"]["language"] == "en"


async def test_公开接口给出文章语言__没发布的改动看不到(postgres_url: str) -> None:
    post_id = str(uuid.uuid4())
    content = {"slug": "a", "title": "标题", "summary": "摘要", "bodyMarkdown": "正文"}
    async with admin_client(postgres_url) as client:
        await client.post("/api/v1/admin/posts", json={"id": post_id, **content})
        published = await client.post(f"/api/v1/admin/posts/{post_id}/publish", json={"version": 1})
        saved = await client.put(
            f"/api/v1/admin/posts/{post_id}",
            json={"version": published.json()["version"], **content, "language": "en"},
        )
        public = await client.get(f"{_URL}/a")

    assert (saved.status_code, saved.json()["language"]) == (200, "en"), saved.text
    assert public.json()["language"] == "zh"


async def test_公开接口给出文章语言__原有文章算中文(
    client: AsyncClient, db_session: AsyncSession
) -> None:
    # inserted without naming the column, as every post from before 0010 was
    await make_post(db_session, "old", published_at=_T)

    assert (await client.get(f"{_URL}/old")).json()["language"] == "zh"


async def test_公开文章详情接口__详情带署名(reader: AsyncClient, db_session: AsyncSession) -> None:
    await make_profile(db_session, "curry", "curry", user_id=None)
    await make_profile(db_session, "linyi", "林一", user_id=WRITER)
    await make_post(db_session, "jia", published_at=_T, user_id=WRITER, old_slugs=("jia-old",))
    await make_post(db_session, "own", published_at=_T)
    await make_post(db_session, "none", published_at=_T, user_id=WRITER_B)

    jia = await reader.get(f"{_URL}/jia")

    assert jia.json()["author"] == {"name": "林一", "handle": "linyi", "departed": False}
    assert WRITER not in jia.text
    assert AUTHOR not in jia.text
    assert (await reader.get(f"{_URL}/own")).json()["author"]["handle"] == "curry"
    assert (await reader.get(f"{_URL}/none")).json()["author"] is None
    assert (await reader.get(f"{_URL}/jia-old")).status_code == 301


async def test_作者资料功能开关__关闭时详情不署名(
    client: AsyncClient, db_session: AsyncSession
) -> None:
    await make_profile(db_session, "curry", "curry", user_id=None)
    await make_post(db_session, "own", published_at=_T)

    response = await client.get(f"{_URL}/own")

    assert (response.status_code, response.json()["author"]) == (200, None)


async def test_文章结构化数据__归属账号没有资料(
    reader: AsyncClient, db_session: AsyncSession
) -> None:
    await make_post(db_session, "none", published_at=_T, user_id=WRITER_B)

    response = await reader.get(f"{_URL}/none")

    assert response.json()["unsigned"] is True
    assert response.json()["author"] is None
    assert WRITER_B not in response.text


async def test_文章结构化数据__有资料时不带无署名标记(
    reader: AsyncClient, db_session: AsyncSession
) -> None:
    await make_profile(db_session, "curry", "curry", user_id=None)
    await make_post(db_session, "own", published_at=_T)

    assert "unsigned" not in (await reader.get(f"{_URL}/own")).json()


async def test_文章结构化数据__开关关闭时别人的文章(
    client: AsyncClient, db_session: AsyncSession
) -> None:
    await make_post(db_session, "none", published_at=_T, user_id=WRITER_B)

    body = (await client.get(f"{_URL}/none")).json()

    assert (body["author"], body["guest"], body["unsigned"]) == (None, True, True)


@pytest.mark.parametrize(
    ("profiles", "pen_name"), [(False, "站长笔名"), (True, "站长笔名"), (True, None)]
)
async def test_公开文章详情接口__站长的响应不变(
    postgres_url: str, db_session: AsyncSession, profiles: bool, pen_name: str | None
) -> None:
    if pen_name is not None:
        await make_profile(db_session, "curry", pen_name, user_id=None)
    await make_post(db_session, "own", published_at=_T, title="标题")
    app = build_app(postgres_url, author_profiles_enabled=profiles)

    async with admin_client(postgres_url, app=app, cookie=None, origin=None) as anonymous:
        content = (await anonymous.get(f"{_URL}/own")).content

    named = profiles and pen_name is not None
    expected: dict[str, object] = {
        "slug": "own",
        "title": "标题",
        "summary": "摘要",
        "coverImageUrl": None,
        "url": "https://blog.curryxu.com/posts/own/",
        "publishedAt": "2026-01-01T08:00:00Z",
        "updatedAt": "2026-01-01T08:00:00Z",
        "readingMinutes": 1,
        "language": "zh",
        "author": {"name": pen_name, "handle": "curry", "departed": False} if named else None,
        "bodyMarkdown": "",
        "previous": None,
        "next": None,
        "tags": [],
        "views": None,
        "likes": None,
        **({"unsigned": True} if profiles and not named else {}),
    }
    assert content == json.dumps(expected, ensure_ascii=False, separators=(",", ":")).encode()


@pytest.mark.parametrize("profiles", [True, False])
async def test_公开文章详情接口__别人的文章带标记(
    postgres_url: str, db_session: AsyncSession, profiles: bool
) -> None:
    await make_profile(db_session, "curry", "站长笔名", user_id=None)
    await make_profile(db_session, "linyi", "林一", user_id=WRITER)
    await make_post(db_session, "own", published_at=_T)
    await make_post(db_session, "jia", published_at=_T, user_id=WRITER)
    await make_post(db_session, "left", published_at=_T, user_id="departed")
    app = build_app(postgres_url, author_profiles_enabled=profiles)

    async with admin_client(postgres_url, app=app, cookie=None, origin=None) as anonymous:
        responses = [await anonymous.get(f"{_URL}/{slug}") for slug in ("own", "jia", "left")]

    own, jia, left = (response.json() for response in responses)
    assert "guest" not in own
    assert (jia["guest"], left["guest"]) == (True, True)
    # a name is there to be given for each with profiles on, and for whoever left always
    assert "unsigned" not in own
    assert "unsigned" not in left
    assert left["author"] == {"name": "已注销的作者", "handle": None, "departed": True}
    if profiles:
        assert jia["author"]["name"] == "林一"
        assert "unsigned" not in jia
    else:
        assert (jia["author"], jia["unsigned"]) == (None, True)
    for response in responses:
        assert WRITER not in response.text
        assert AUTHOR not in response.text


# The view and like counts of a post (add-article-rail).


@pytest.mark.parametrize(
    ("views", "likes", "counted", "expected"),
    [
        (True, False, True, (1204, None)),
        (False, True, True, (None, 3)),
        (True, True, False, (0, 0)),
    ],
    ids=["只开阅读量", "只开点赞", "没有记录"],
)
async def test_公开文章详情接口__详情带数字(
    postgres_url: str,
    db_session: AsyncSession,
    views: bool,
    likes: bool,
    counted: bool,
    expected: tuple[int | None, int | None],
) -> None:
    post = await make_post(db_session, "a", published_at=_T)
    if counted:
        db_session.add(PostViewCount(post_id=post.id, views=1204))
        db_session.add_all(PostLike(post_id=post.id, user_id=f"account-{n}") for n in range(3))
        db_session.add(PostFavorite(post_id=post.id, user_id="account-favorite"))
        await db_session.commit()
    app = build_app(postgres_url, view_count_enabled=views, reactions_enabled=likes)

    async with admin_client(postgres_url, app=app, cookie=None, origin=None) as anonymous:
        response = await anonymous.get(f"{_URL}/a")

    body = response.json()
    assert (body["views"], body["likes"]) == expected
    assert "favorites" not in body
    assert "account-" not in response.text


async def test_公开文章详情接口__数字读失败(
    postgres_url: str,
    db_session: AsyncSession,
    caplog: pytest.LogCaptureFixture,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    async def _fail(session: AsyncSession, *_: object, **__: object) -> None:
        # the database refuses it, which leaves the transaction aborted unless a savepoint holds it
        await session.execute(text("SELECT 1/0"))

    for day, slug in enumerate(("jia", "yi", "bing")):
        await make_post(db_session, slug, published_at=_T + timedelta(days=day))
    monkeypatch.setattr(repositories, "find_counts", _fail)
    app = build_app(postgres_url, view_count_enabled=True, reactions_enabled=True)

    async with admin_client(postgres_url, app=app, cookie=None, origin=None) as anonymous:
        response = await anonymous.get(f"{_URL}/yi")

    assert response.status_code == 200
    body = response.json()
    assert (body["views"], body["likes"]) == (None, None)
    assert (body["previous"]["slug"], body["next"]["slug"]) == ("jia", "bing")
    (warning,) = [record for record in caplog.records if record.levelname == "WARNING"]
    assert "DataError" in warning.getMessage()
    assert "SELECT" not in caplog.text
    assert warning.exc_info is None

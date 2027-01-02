from __future__ import annotations

import json
from collections.abc import AsyncIterator
from datetime import UTC, datetime

import httpx
import pytest
from sqlalchemy import select, text, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.content.authors import repositories
from app.content.authors.models import AuthorProfile
from app.content.interactions.models import PostViewCount
from app.content.models import Post, PostStatus
from tests.integration.admin_client import (
    AUTHOR,
    SITE,
    STRANGER,
    WRITER,
    WRITER_B,
    add_writer,
    admin_client,
    build_app,
    same_app_client,
)
from tests.integration.overlap import overlapped
from tests.integration.posts_factory import make_post, make_profile

_DAY = [datetime(2026, 12, day, tzinfo=UTC) for day in range(1, 10)]
_PROFILE = "/api/v1/admin/profile"


@pytest.fixture
async def writer(postgres_url: str, db_session: AsyncSession) -> AsyncIterator[httpx.AsyncClient]:
    """An invited writer called 林一, beside the site owner, with author profiles switched on."""
    await make_profile(db_session, "curry", "curry", user_id=None)
    await make_profile(db_session, "linyi", "林一", user_id=WRITER, bio="旧简介")
    await add_writer(db_session, WRITER)
    app = build_app(postgres_url, author_profiles_enabled=True)
    async with admin_client(postgres_url, app=app, sub=WRITER) as ac:
        yield ac


async def _stored(session: AsyncSession) -> set[tuple[str, str, str]]:
    rows = await session.execute(
        select(AuthorProfile.handle, AuthorProfile.name, AuthorProfile.bio)
    )
    await session.rollback()
    return {(handle, name, bio) for handle, name, bio in rows}


_UNTOUCHED = {("curry", "curry", ""), ("linyi", "林一", "旧简介")}


async def test_维护自己的资料__改笔名(writer: httpx.AsyncClient, db_session: AsyncSession) -> None:
    await make_post(db_session, "a", published_at=_DAY[0], user_id=WRITER)
    before = await writer.get(_PROFILE)

    saved = await writer.put(_PROFILE, json={"name": "  林二 ", "bio": " 写工具 "})
    read = await writer.get(_PROFILE)
    post = await writer.get("/api/v1/posts/a")

    expected = {"handle": "linyi", "name": "林二", "bio": "写工具"}
    assert before.json() == {"handle": "linyi", "name": "林一", "bio": "旧简介"}
    assert (saved.status_code, saved.json()) == (200, expected)
    assert read.json() == expected
    assert post.json()["author"] == {"handle": "linyi", "name": "林二", "departed": False}
    assert WRITER not in saved.text + read.text
    assert await _stored(db_session) == {("curry", "curry", ""), ("linyi", "林二", "写工具")}


async def test_维护自己的资料__站长改自己的资料(
    postgres_url: str, db_session: AsyncSession
) -> None:
    await make_profile(db_session, "curry", "curry", user_id=None)
    app = build_app(postgres_url, author_profiles_enabled=True)

    async with admin_client(postgres_url, app=app) as owner:
        # only the case of its own name changes: no conflict with itself
        response = await owner.put(_PROFILE, json={"name": "Curry", "bio": ""})

    assert response.json() == {"handle": "curry", "name": "Curry", "bio": ""}


async def test_维护自己的资料__长度按码点计(writer: httpx.AsyncClient) -> None:
    # outside the BMP: two UTF-16 units each, one code point
    content = {"name": "\U00020bb7" * 30, "bio": "\U00020bb7" * 100}

    response = await writer.put(_PROFILE, json=content)

    assert (response.status_code, response.json()) == (200, {"handle": "linyi", **content})


@pytest.mark.parametrize(
    ("field", "value", "code"),
    [
        ("name", "CURRY", "name_taken"),
        ("name", " curry ", "name_taken"),
        ("name", "已注销的作者", "name_reserved"),
        ("name", "Former author", "name_reserved"),
        ("name", "Former  author", "name_reserved"),
        ("name", "Former\u3000author", "name_reserved"),
        ("name", "FORMER AUTHOR", "name_reserved"),
        ("name", "", "name_length"),
        ("name", "   ", "name_length"),
        ("name", "名" * 31, "name_length"),
        ("name", "cur\u200bry", "name_invalid"),
        ("name", "\u202eyrruc", "name_invalid"),
        ("name", "\ufeffcurry", "name_invalid"),
        ("name", "a\x00b", "name_invalid"),
        ("name", "cur\u034fry", "name_invalid"),
        ("name", "Former\ufe0f author", "name_invalid"),
        ("name", "\u115f\u1160", "name_invalid"),
        ("name", "a\u17b4b", "name_invalid"),
        ("name", "a\u180bb", "name_invalid"),
        ("name", "a\u180fb", "name_invalid"),
        ("name", "\u3164", "name_invalid"),
        ("name", "curry\uffa0", "name_invalid"),
        ("name", "curry\U000e0100", "name_invalid"),
        ("name", "curry\U000e0fff", "name_invalid"),
        ("name", "a\nb", "name_invalid"),
        ("name", "a\u2028b", "name_invalid"),
        ("name", "a\ud800", "name_invalid"),
        ("bio", "介" * 101, "bio_length"),
        ("bio", "a\x00b", "bio_invalid"),
        ("bio", "a\nb", "bio_invalid"),
        ("bio", "a\ud800", "bio_invalid"),
    ],
)
async def test_维护自己的资料__重名与保留名及不合格内容(
    writer: httpx.AsyncClient,
    db_session: AsyncSession,
    field: str,
    value: str,
    code: str,
) -> None:
    content = {"name": "林二", "bio": "新简介", field: value}

    # dumped here: the client cannot encode a lone surrogate, but a caller can escape one
    response = await writer.put(
        _PROFILE, content=json.dumps(content), headers={"Content-Type": "application/json"}
    )

    assert response.status_code == 400, response.text
    assert [(e["field"], e["code"]) for e in response.json()["errors"]] == [(field, code)]
    assert await _stored(db_session) == _UNTOUCHED


@pytest.mark.parametrize(
    ("sent", "stored"),
    [("林  二", "林 二"), ("林\u3000\u00a0二", "林 二"), ("名" * 14 + "   " + "名" * 15, None)],
)
async def test_维护自己的资料__笔名里连续空白合成一个空格(
    writer: httpx.AsyncClient, sent: str, stored: str | None
) -> None:
    response = await writer.put(_PROFILE, json={"name": sent, "bio": ""})

    # None: 31 as sent, 30 once the run is one space
    assert response.status_code == 200, response.text
    assert response.json()["name"] == (stored or "名" * 14 + " " + "名" * 15)


async def test_维护自己的资料__笔名按NFC保存与计长(writer: httpx.AsyncClient) -> None:
    # 60 code points as typed, 30 once composed
    response = await writer.put(_PROFILE, json={"name": "e\u0301" * 30, "bio": ""})

    assert response.status_code == 200, response.text
    assert response.json()["name"] == "\u00e9" * 30


async def test_维护自己的资料__组合写法不同的同名算重名(
    writer: httpx.AsyncClient, db_session: AsyncSession
) -> None:
    await make_profile(db_session, "zoe", "Zo\u00e9", user_id=WRITER_B)

    response = await writer.put(_PROFILE, json={"name": "Zoe\u0301", "bio": ""})

    assert response.status_code == 400, response.text
    assert response.json()["errors"][0]["code"] == "name_taken"


async def test_维护自己的资料__两个字段都不合格时一起指出(writer: httpx.AsyncClient) -> None:
    response = await writer.put(_PROFILE, json={"name": "", "bio": "介" * 101})

    assert [e["field"] for e in response.json()["errors"]] == ["name", "bio"]


async def test_维护自己的资料__主页地址只读(
    writer: httpx.AsyncClient, db_session: AsyncSession
) -> None:
    response = await writer.put(_PROFILE, json={"name": "林二", "bio": "", "handle": "other"})

    assert response.status_code == 400, response.text
    assert await _stored(db_session) == _UNTOUCHED


async def test_维护自己的资料__没有资料不新建(postgres_url: str, db_session: AsyncSession) -> None:
    await add_writer(db_session, WRITER_B)
    app = build_app(postgres_url, author_profiles_enabled=True)

    async with admin_client(postgres_url, app=app, sub=WRITER_B) as client:
        answers = [
            await client.get(_PROFILE),
            await client.put(_PROFILE, json={"name": "乙", "bio": ""}),
            await client.put(_PROFILE, json={"name": "", "bio": ""}),
        ]

    assert [(a.status_code, a.json()["code"]) for a in answers] == [(404, "profile_missing")] * 3
    assert await _stored(db_session) == set()


@pytest.mark.parametrize("enabled", [True, False], ids=["on", "off"])
async def test_维护自己的资料__未登录与无权(
    postgres_url: str, db_session: AsyncSession, enabled: bool
) -> None:
    await make_profile(db_session, "curry", "curry", user_id=None)
    app = build_app(postgres_url, author_profiles_enabled=enabled)
    content = {"name": "冒充", "bio": ""}

    async with (
        admin_client(postgres_url, app=app, cookie=None) as anonymous,
        same_app_client(app, sub=STRANGER) as stranger,
    ):
        answers = [
            await anonymous.get(_PROFILE),
            await anonymous.put(_PROFILE, json=content),
            await stranger.get(_PROFILE),
            await stranger.put(_PROFILE, json=content, headers={"Origin": SITE}),
        ]

    assert [(a.status_code, a.json()["code"]) for a in answers] == [
        (401, "unauthenticated"),
        (401, "unauthenticated"),
        (403, "not_author"),
        (403, "not_author"),
    ]
    assert await _stored(db_session) == {("curry", "curry", "")}


async def test_作者资料功能开关__关闭时的写作页面_资料接口是profiles_off(
    postgres_url: str, db_session: AsyncSession
) -> None:
    await make_profile(db_session, "curry", "curry", user_id=None)

    async with admin_client(postgres_url) as owner:
        answers = [
            await owner.get(_PROFILE),
            await owner.put(_PROFILE, json={"name": "新名", "bio": ""}),
        ]

    assert [(a.status_code, a.json()["code"]) for a in answers] == [(404, "profiles_off")] * 2
    assert await _stored(db_session) == {("curry", "curry", "")}


async def test_维护自己的资料__并发改同名一成一败(
    postgres_url: str, db_session: AsyncSession
) -> None:
    await make_profile(db_session, "linyi", "林一", user_id=WRITER)
    await make_profile(db_session, "yi", "乙", user_id=WRITER_B)
    await add_writer(db_session, WRITER)
    await add_writer(db_session, WRITER_B)
    app = build_app(postgres_url, author_profiles_enabled=True)

    async with (
        admin_client(postgres_url, app=app, sub=WRITER) as first,
        same_app_client(app, sub=WRITER_B) as second,
    ):
        answers = await overlapped(
            db_session,
            first.put(_PROFILE, json={"name": "Same", "bio": ""}),
            second.put(_PROFILE, json={"name": "same", "bio": ""}),
            table="author_profiles",
        )

    # both are released at once, so either may win
    won, lost = sorted(answers, key=lambda answer: answer.status_code)
    assert (won.status_code, lost.status_code) == (200, 400), lost.text
    assert lost.json()["errors"][0]["code"] == "name_taken"
    kept = {("linyi", "林一", ""), ("yi", "乙", "")}
    handle = won.json()["handle"]
    expected = {row for row in kept if row[0] != handle} | {(handle, won.json()["name"], "")}
    assert await _stored(db_session) == expected


async def test_作者公开资料__公开接口不带账号信息(
    reader: httpx.AsyncClient, db_session: AsyncSession
) -> None:
    await make_profile(db_session, "linyi", "林一", user_id=WRITER, bio="写一点方法和工具")
    await make_post(db_session, "a", published_at=_DAY[0], user_id=WRITER)
    expected = {"handle": "linyi", "name": "林一", "bio": "写一点方法和工具", "postCount": 1}

    listed = await reader.get("/api/v1/authors")
    one = await reader.get("/api/v1/authors/linyi")

    assert (listed.status_code, listed.json()) == (200, {"items": [expected]})
    assert (one.status_code, one.json()) == (200, {**expected, "views": None})
    assert WRITER not in listed.text + one.text
    assert AUTHOR not in listed.text + one.text


async def test_作者主页__只列本人已发布的文章__篇数(
    reader: httpx.AsyncClient, db_session: AsyncSession
) -> None:
    await make_profile(db_session, "curry", "curry", user_id=None)
    await make_profile(db_session, "linyi", "林一", user_id=WRITER)
    for slug, status, owner in (
        ("a", "published", WRITER),
        ("b", "published", WRITER),
        ("c", "draft", WRITER),
        ("d", "unpublished", WRITER),
        ("e", "published", None),
    ):
        at = None if status == "draft" else _DAY[0]
        await make_post(db_session, slug, status=status, published_at=at, user_id=owner)

    assert (await reader.get("/api/v1/authors/linyi")).json()["postCount"] == 2
    assert (await reader.get("/api/v1/authors/curry")).json()["postCount"] == 1


async def _read_posts(session: AsyncSession) -> None:
    """Jia has two published posts read 10 and 5 times, an unpublished one read 100 times and a
    draft; the site owner has one read 7 times."""
    await make_profile(session, "curry", "curry", user_id=None)
    await make_profile(session, "jia", "甲", user_id=WRITER)
    for slug, status, owner, views in (
        ("a", "published", WRITER, 10),
        ("b", "published", WRITER, 5),
        ("c", "unpublished", WRITER, 100),
        ("d", "draft", WRITER, None),
        ("e", "published", None, 7),
    ):
        at = None if status == "draft" else _DAY[0]
        post = await make_post(session, slug, status=status, published_at=at, user_id=owner)
        if views is not None:
            session.add(PostViewCount(post_id=post.id, views=views))
    await session.commit()


async def test_作者的阅读总数__只算已发布(postgres_url: str, db_session: AsyncSession) -> None:
    await _read_posts(db_session)
    await make_profile(db_session, "yi", "乙", user_id=WRITER_B)
    app = build_app(postgres_url, author_profiles_enabled=True, view_count_enabled=True)

    async with admin_client(postgres_url, app=app, cookie=None, origin=None) as client:
        jia = (await client.get("/api/v1/authors/jia")).json()
        owner = (await client.get("/api/v1/authors/curry")).json()
        unread = (await client.get("/api/v1/authors/yi")).json()
        await db_session.execute(
            update(Post).where(Post.title == "b").values(status=PostStatus.UNPUBLISHED)
        )
        await db_session.commit()
        after = (await client.get("/api/v1/authors/jia")).json()

    assert (jia["views"], owner["views"], unread["views"]) == (15, 7, 0)
    assert after["views"] == 10


async def test_作者的阅读总数__开关关着(postgres_url: str, db_session: AsyncSession) -> None:
    await _read_posts(db_session)
    app = build_app(postgres_url, author_profiles_enabled=True, view_count_enabled=False)

    async with admin_client(postgres_url, app=app, cookie=None, origin=None) as client:
        response = await client.get("/api/v1/authors/jia")

    assert response.json() == {
        "handle": "jia",
        "name": "甲",
        "bio": "",
        "postCount": 2,
        "views": None,
    }


async def test_作者的阅读总数__读失败(
    postgres_url: str,
    db_session: AsyncSession,
    caplog: pytest.LogCaptureFixture,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    async def _fail(session: AsyncSession, *_: object) -> None:
        # the database refuses it, which leaves the transaction aborted unless a savepoint holds it
        await session.execute(text("SELECT 1/0"))

    await _read_posts(db_session)
    await db_session.execute(
        update(AuthorProfile).where(AuthorProfile.handle == "jia").values(bio="写工具")
    )
    await db_session.commit()
    monkeypatch.setattr(repositories, "sum_views", _fail)
    app = build_app(postgres_url, author_profiles_enabled=True, view_count_enabled=True)

    async with admin_client(postgres_url, app=app, cookie=None, origin=None) as client:
        response = await client.get("/api/v1/authors/jia")

    assert (response.status_code, response.json()) == (
        200,
        {"handle": "jia", "name": "甲", "bio": "写工具", "postCount": 2, "views": None},
    )
    (warning,) = [record for record in caplog.records if record.levelname == "WARNING"]
    assert "DataError" in warning.getMessage()
    assert "SELECT" not in caplog.text
    assert WRITER not in caplog.text
    assert warning.exc_info is None


async def test_首页作者列表__站长排第一其余按首次发布时间(
    reader: httpx.AsyncClient, db_session: AsyncSession
) -> None:
    await make_profile(db_session, "curry", "curry", user_id=None)
    await make_profile(db_session, "aa-late", "后来", user_id=WRITER)
    await make_profile(db_session, "zz-early", "先来", user_id=WRITER_B)
    await make_post(db_session, "late", published_at=_DAY[3], user_id=WRITER)
    await make_post(db_session, "early", published_at=_DAY[1], user_id=WRITER_B)
    # a newer post must not move an author back
    await make_post(db_session, "newer", published_at=_DAY[5], user_id=WRITER_B)
    await make_post(db_session, "owner", published_at=_DAY[4])

    items = (await reader.get("/api/v1/authors")).json()["items"]

    assert [item["handle"] for item in items] == ["curry", "zz-early", "aa-late"]


async def test_作者主页__没有已发布文章(
    reader: httpx.AsyncClient, db_session: AsyncSession
) -> None:
    await make_profile(db_session, "yi", "乙", user_id=WRITER)
    await make_post(db_session, "draft", status="draft", published_at=None, user_id=WRITER)

    one = await reader.get("/api/v1/authors/yi")
    listed = await reader.get("/api/v1/authors")

    assert (one.status_code, one.json()["postCount"]) == (200, 0)
    assert listed.json() == {"items": []}


@pytest.mark.parametrize("handle", ["nobody", "NOBODY", "a%00b"])
async def test_作者主页__不存在(reader: httpx.AsyncClient, handle: str) -> None:
    response = await reader.get(f"/api/v1/authors/{handle}")

    assert response.status_code == 404
    assert response.headers["content-type"] == "application/problem+json"
    assert response.headers["cache-control"] == "no-store"


async def test_作者公开资料__可缓存并支持304(
    reader: httpx.AsyncClient, db_session: AsyncSession
) -> None:
    await make_profile(db_session, "curry", "curry", user_id=None)

    for path in ("/api/v1/authors", "/api/v1/authors/curry"):
        first = await reader.get(path)
        again = await reader.get(path, headers={"If-None-Match": first.headers["etag"]})

        assert first.headers["cache-control"] == "no-cache"
        assert again.status_code == 304


async def test_作者资料功能开关__默认关闭(
    postgres_url: str, db_session: AsyncSession, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.delenv("AUTHOR_PROFILES_ENABLED", raising=False)
    await make_profile(db_session, "curry", "curry", user_id=None)
    await make_post(db_session, "a", published_at=_DAY[0])

    async with admin_client(postgres_url, cookie=None, origin=None) as client:
        for path in ("/api/v1/authors", "/api/v1/authors/curry"):
            response = await client.get(path)

            assert response.status_code == 404
            assert response.headers["content-type"] == "application/problem+json"
            assert response.headers["cache-control"] == "no-store"
            assert "curry" not in response.text

        listed = (await client.get("/api/v1/posts")).json()["items"]
        assert [item["author"] for item in listed] == [None]
        assert (await client.get("/api/v1/posts/a")).json()["author"] is None

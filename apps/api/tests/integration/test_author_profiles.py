from __future__ import annotations

import asyncio
import json
import uuid
from collections.abc import AsyncIterator
from datetime import UTC, datetime

import httpx
import pytest
from sqlalchemy import event, select, text, update
from sqlalchemy.engine import Engine
from sqlalchemy.ext.asyncio import AsyncSession

from app.content.authors import repositories
from app.content.authors.models import AuthorProfile
from app.content.interactions.models import PostViewCount
from app.content.models import Post, PostStatus
from app.core.quota import lock_quota
from tests.integration.admin_client import (
    AUTHOR,
    SITE,
    STRANGER,
    WRITER,
    WRITER_B,
    add_writer,
    admin_client,
    build_app,
    publish_as_owner_approved,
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
    app = build_app(postgres_url, open_writing=True)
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

    public = {"handle": "linyi", "name": "林一", "bio": "旧简介", "isPublic": True}
    public |= {"awaitsFirstPost": False}
    proposal = {"name": "林二", "bio": "写工具", "state": "pending", "reason": None}
    expected = public | {"proposal": proposal}
    assert before.json() == public | {"proposal": None}
    assert (saved.status_code, saved.json()) == (200, expected)
    assert read.json() == expected
    # the byline stays until the site owner approves
    assert post.json()["author"] == {"handle": "linyi", "name": "林一", "departed": False}
    assert WRITER not in saved.text + read.text
    assert await _stored(db_session) == _UNTOUCHED


async def test_维护自己的资料__站长改自己的资料(
    postgres_url: str, db_session: AsyncSession
) -> None:
    await make_profile(db_session, "curry", "curry", user_id=None)
    app = build_app(postgres_url, author_profiles_enabled=True)

    async with admin_client(postgres_url, app=app) as owner:
        # only the case of its own name changes: no conflict with itself
        response = await owner.put(_PROFILE, json={"name": "Curry", "bio": ""})

    public = {"proposal": None, "isPublic": True, "awaitsFirstPost": False}
    assert response.json() == {"handle": "curry", "name": "Curry", "bio": ""} | public


async def test_维护自己的资料__长度按码点计(writer: httpx.AsyncClient) -> None:
    # outside the BMP: two UTF-16 units each, one code point
    content = {"name": "\U00020bb7" * 30, "bio": "\U00020bb7" * 100}

    response = await writer.put(_PROFILE, json=content)

    never = {"proposal": None, "isPublic": False, "awaitsFirstPost": True}
    assert (response.status_code, response.json()) == (200, {"handle": "linyi", **content} | never)


@pytest.mark.parametrize(
    ("field", "value", "code"),
    [
        ("name", "CURRY", "name_reserved"),
        ("name", " curry ", "name_reserved"),
        ("name", "已注销的作者", "name_reserved"),
        ("name", "Former author", "name_reserved"),
        ("name", "Former  author", "name_reserved"),
        ("name", "Former\u3000author", "name_reserved"),
        ("name", "FORMER AUTHOR", "name_reserved"),
        ("name", "已注销的作者 · Former author", "name_reserved"),
        ("name", "已注销的作者 · former author", "name_reserved"),
        ("name", "未署名 · Unsigned", "name_reserved"),
        ("name", "未署名 · unsigned", "name_reserved"),
        ("name", "未署名  ·  UNSIGNED", "name_reserved"),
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
    app = build_app(postgres_url, open_writing=True)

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
    app = build_app(postgres_url, open_writing=True)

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
    # follows are off here, so nobody can be followed, and no views are counted
    assert (one.status_code, one.json()) == (200, expected | {"followable": False, "views": None})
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
    # published, and not read yet: nothing is counted for it
    await make_post(db_session, "f", published_at=_DAY[0], user_id=WRITER_B)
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
        "followable": False,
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
        {
            "handle": "jia",
            "name": "甲",
            "bio": "写工具",
            "postCount": 2,
            "views": None,
            "followable": False,
        },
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


async def test_作者主页__还没有已发布文章(
    reader: httpx.AsyncClient, db_session: AsyncSession
) -> None:
    await make_profile(db_session, "curry", "curry", user_id=None)
    await make_profile(db_session, "yi", "乙", user_id=WRITER, bio="乙的简介")
    for slug, owner in (("owners", None), ("yis", WRITER)):
        await make_post(db_session, slug, status="draft", published_at=None, user_id=owner)

    owner_page = await reader.get("/api/v1/authors/curry")
    listed = await reader.get("/api/v1/authors")

    assert (owner_page.status_code, owner_page.json()["postCount"]) == (200, 0)
    assert listed.json() == {"items": []}
    # the writer's page and post list answer exactly as for an address nobody has
    for path in ("/api/v1/authors/{}", "/api/v1/posts?author={}"):
        theirs = await reader.get(path.format("yi"))
        nobodys = await reader.get(path.format("nobody"))

        assert (theirs.status_code, theirs.headers.raw, theirs.content) == (
            nobodys.status_code,
            nobodys.headers.raw,
            nobodys.content,
        )
        assert "乙" not in theirs.text
    assert (await reader.get("/api/v1/authors/yi")).status_code == 404


async def test_作者主页__第一篇通过与最后一篇下线(
    postgres_url: str, db_session: AsyncSession
) -> None:
    await make_profile(db_session, "linyi", "林一", user_id=WRITER)
    await add_writer(db_session, WRITER)
    app = build_app(postgres_url, open_writing=True)
    post_id = str(uuid.uuid4())
    url = f"/api/v1/admin/posts/{post_id}"
    draft = {
        "id": post_id,
        "slug": "first",
        "title": "第一篇",
        "summary": "摘要",
        "bodyMarkdown": "正文",
        "tags": [],
        "language": "zh",
    }

    async with (
        admin_client(postgres_url, app=app, sub=WRITER) as writer,
        same_app_client(app, sub=None) as reader,
    ):
        created = await writer.post("/api/v1/admin/posts", json=draft)
        assert created.status_code == 201, created.text
        before = (await reader.get("/api/v1/authors/linyi")).status_code
        await publish_as_owner_approved(app, writer, post_id)
        approved = (await reader.get("/api/v1/authors/linyi")).status_code
        version = (await writer.get(url)).json()["version"]
        hidden = await writer.post(f"{url}/unpublish", json={"version": version})
        assert hidden.status_code == 200, hidden.text
        after = (await reader.get("/api/v1/authors/linyi")).status_code

    assert (before, approved, after) == (404, 200, 404)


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


@pytest.mark.parametrize(
    "name",
    ["\u0301\u0308", "\u2800", "\ue000", "林\u2800一"],
    ids=ascii,
)
async def test_维护自己的资料__看不见的笔名(
    writer: httpx.AsyncClient, db_session: AsyncSession, name: str
) -> None:
    response = await writer.put(_PROFILE, json={"name": name, "bio": "新简介"})

    assert response.status_code == 400, response.text
    assert [(e["field"], e["code"], e["message"]) for e in response.json()["errors"]] == [
        ("name", "name_invalid", "含有不允许的字符")
    ]
    assert await _stored(db_session) == _UNTOUCHED


async def test_维护自己的资料__常见的名字都能用(writer: httpx.AsyncClient) -> None:
    names = ["林一", "田中さくら", "José", "Łukasz", "O'Neil", "🌸", "\u2764\ufe0f", "👍🏽"]
    saved = []
    for name in names:
        response = await writer.put(_PROFILE, json={"name": name, "bio": ""})
        assert response.status_code == 200, response.text
        saved.append((await writer.get(_PROFILE)).json()["name"])

    assert saved == names


async def test_作者公开资料__公开查询不读没通过的列(
    reader: httpx.AsyncClient, db_session: AsyncSession
) -> None:
    await make_profile(db_session, "linyi", "林一", user_id=WRITER)
    await make_post(db_session, "a", published_at=_DAY[0], user_id=WRITER)
    sent: list[str] = []

    def _record(conn: object, cursor: object, statement: str, *args: object) -> None:
        sent.append(statement)

    event.listen(Engine, "before_cursor_execute", _record)
    try:
        for path in ("/api/v1/authors", "/api/v1/authors/linyi", "/api/v1/posts/a"):
            assert (await reader.get(path)).status_code == 200
    finally:
        event.remove(Engine, "before_cursor_execute", _record)

    assert any("author_profiles.name" in statement for statement in sent)
    assert not [statement for statement in sent if "proposed_" in statement]


_RESERVED_ERROR = ("name", "name_reserved", "这个笔名是保留名，不能使用")
_TAKEN_ERROR = ("name", "name_taken", "这个笔名已经有人用了")


def _errors(response: httpx.Response) -> list[tuple[str, str, str]]:
    assert response.status_code == 400, response.text
    return [(e["field"], e["code"], e["message"]) for e in response.json()["errors"]]


async def _propose(
    session: AsyncSession, handle: str, name: str, *, reason: str | None = None
) -> None:
    """A name waiting for the site owner, or sent back with a reason."""
    await session.execute(
        update(AuthorProfile)
        .where(AuthorProfile.handle == handle)
        .values(
            proposed_name=name,
            proposed_bio="",
            proposed_at=_DAY[0] if reason is None else None,
            proposal_reason=reason,
        )
    )
    await session.commit()


@pytest.mark.parametrize(
    "name",
    [
        "站长",
        "CurryXu",
        "Ad-min",
        "c.u r_r y",
        "ｃｕｒｒｙ",
        "\u0441urry",
        "\u03bfwner",
        "r00t",
    ],
    ids=ascii,
)
async def test_不能冒用的笔名__保留名的各种写法与形近字母(
    writer: httpx.AsyncClient, db_session: AsyncSession, name: str
) -> None:
    response = await writer.put(_PROFILE, json={"name": name, "bio": "新简介"})

    assert _errors(response) == [_RESERVED_ERROR]
    assert await _stored(db_session) == _UNTOUCHED


async def test_不能冒用的笔名__只是含有保留名(writer: httpx.AsyncClient) -> None:
    for name in ("小站长日记", "Curry的猫"):
        response = await writer.put(_PROFILE, json={"name": name, "bio": ""})

        assert (response.status_code, response.json()["name"]) == (200, name), response.text


async def test_不能冒用的笔名__站长改名后新笔名也受保护(
    writer: httpx.AsyncClient, postgres_url: str, db_session: AsyncSession
) -> None:
    app = build_app(postgres_url, open_writing=True)
    async with admin_client(postgres_url, app=app) as owner:
        assert (await owner.put(_PROFILE, json={"name": "Nova", "bio": ""})).status_code == 200

    for name in ("nova", "N\u043eva"):
        response = await writer.put(_PROFILE, json={"name": name, "bio": "新简介"})

        assert _errors(response) == [_TAKEN_ERROR]
    assert await _stored(db_session) == {("curry", "Nova", ""), ("linyi", "林一", "旧简介")}


async def test_不能冒用的笔名__站长用保留名(postgres_url: str, db_session: AsyncSession) -> None:
    await make_profile(db_session, "curry", "curry", user_id=None)
    app = build_app(postgres_url, author_profiles_enabled=True)

    async with admin_client(postgres_url, app=app) as owner:
        for name in ("站长", "curryxu", "curry"):
            response = await owner.put(_PROFILE, json={"name": name, "bio": ""})
            assert (response.status_code, response.json()["name"]) == (200, name), response.text
        for name in ("已注销的作者", "Former author"):
            response = await owner.put(_PROFILE, json={"name": name, "bio": ""})
            assert _errors(response) == [_RESERVED_ERROR]

    assert await _stored(db_session) == {("curry", "curry", "")}


@pytest.mark.parametrize("waiting", [False, True], ids=["public", "pending"])
@pytest.mark.parametrize(
    ("theirs", "sent"),
    [("Anna", "\u0410nna"), ("林二", "林二"), ("Same Name", "same-name")],
    ids=ascii,
)
async def test_不能冒用的笔名__和别的作者形近(
    writer: httpx.AsyncClient, db_session: AsyncSession, theirs: str, sent: str, waiting: bool
) -> None:
    await make_profile(db_session, "yi", "乙" if waiting else theirs, user_id=WRITER_B)
    if waiting:
        await _propose(db_session, "yi", theirs)
    before = await _stored(db_session)

    response = await writer.put(_PROFILE, json={"name": sent, "bio": "新简介"})

    assert _errors(response) == [_TAKEN_ERROR]
    assert await _stored(db_session) == before


async def test_不能冒用的笔名__退回的与自己等待中的笔名不占用(
    writer: httpx.AsyncClient, db_session: AsyncSession
) -> None:
    await make_profile(db_session, "yi", "乙", user_id=WRITER_B)
    await _propose(db_session, "yi", "Anna", reason="不能冒充别人")
    await _propose(db_session, "linyi", "Bella")

    for name in ("\u0410nna", "Bella"):
        response = await writer.put(_PROFILE, json={"name": name, "bio": ""})

        assert response.status_code == 200, response.text


async def test_不能冒用的笔名__笔名没变时不比也不拿查重锁(
    writer: httpx.AsyncClient, postgres_url: str, db_session: AsyncSession
) -> None:
    # two names that pass for each other, as could be saved before they were compared
    await make_profile(db_session, "curry", "Nova", user_id=None)
    await make_profile(db_session, "linyi", "N\u043eva", user_id=WRITER)
    app = build_app(postgres_url, open_writing=True)

    async with admin_client(postgres_url, app=app) as owner:
        await lock_quota(db_session, "pen-names")  # held by someone else
        async with asyncio.timeout(30):
            answers = [
                await writer.put(_PROFILE, json={"name": "N\u043eva", "bio": "改"}),
                await owner.put(_PROFILE, json={"name": "Nova", "bio": "改"}),
            ]
        await db_session.rollback()

    assert [a.status_code for a in answers] == [200, 200], [a.text for a in answers]


async def test_不能冒用的笔名__两位作者同时改成形近的名字一成一败(
    postgres_url: str, db_session: AsyncSession
) -> None:
    await make_profile(db_session, "linyi", "林一", user_id=WRITER)
    await make_profile(db_session, "yi", "乙", user_id=WRITER_B)
    await add_writer(db_session, WRITER)
    await add_writer(db_session, WRITER_B)
    app = build_app(postgres_url, open_writing=True)

    async with (
        admin_client(postgres_url, app=app, sub=WRITER) as first,
        same_app_client(app, sub=WRITER_B) as second,
    ):
        answers = await overlapped(
            db_session,
            first.put(_PROFILE, json={"name": "Anna", "bio": ""}),
            second.put(_PROFILE, json={"name": "\u0410nna", "bio": ""}),
            table="author_profiles",
        )

    assert answers[0].status_code == 200, answers[0].text
    assert _errors(answers[1]) == [_TAKEN_ERROR]
    assert await _stored(db_session) == {("linyi", "Anna", ""), ("yi", "乙", "")}


async def test_不能冒用的笔名__站长与作者同时互换笔名(
    postgres_url: str, db_session: AsyncSession
) -> None:
    await make_profile(db_session, "curry", "Nova", user_id=None)
    await make_profile(db_session, "linyi", "林一", user_id=WRITER)
    await add_writer(db_session, WRITER)
    app = build_app(postgres_url, open_writing=True)

    async with (
        admin_client(postgres_url, app=app) as owner,
        same_app_client(app, sub=WRITER) as writer,
    ):
        answers = await overlapped(
            db_session,
            owner.put(_PROFILE, json={"name": "林一", "bio": ""}),
            writer.put(_PROFILE, json={"name": "Nova", "bio": ""}),
            table="author_profiles",
        )

    assert [_errors(answer) for answer in answers] == [[_TAKEN_ERROR]] * 2
    assert await _stored(db_session) == {("curry", "Nova", ""), ("linyi", "林一", "")}

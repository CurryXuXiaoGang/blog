"""post-reactions: likes and favorites against a real database (design D33, D44, D46, D48, D49)."""

from __future__ import annotations

import asyncio
from collections.abc import AsyncGenerator
from datetime import UTC, datetime, timedelta
from typing import Any

import httpx
import pytest
from fastapi import FastAPI
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from app.content.interactions.models import PostFavorite, PostLike
from app.content.models import Post, PostStatus
from app.core import quota
from app.core.auth import TokenVerifier
from app.core.readers import lock_account
from app.core.readers.models import DeletedAccount
from tests.integration.admin_client import build_app
from tests.integration.overlap import overlapped
from tests.integration.posts_factory import make_post, make_profile
from tests.integration.reader_client import OTHER_READER, READER, reader_client, reader_token

_T = datetime(2026, 1, 1, 8, 0, tzinfo=UTC)
_FAVORITES = "/api/v1/me/favorites"
_OFFLINE = "/api/v1/me/offline-reactions"
_NEITHER = {"liked": False, "favorited": False}


def _mine(slug: str = "a", action: str = "") -> str:
    return f"/api/v1/me/posts/{slug}{action and f'/{action}'}"


def _as(sub: str, **claims: object) -> dict[str, str]:
    return {"Cookie": f"cx_access={reader_token(sub, **claims)}"}


@pytest.fixture
def app(postgres_url: str) -> FastAPI:
    app = build_app(postgres_url, reactions_enabled=True)
    # held still, so that no rate window closes during a test
    app.state.clock = lambda: _T
    return app


@pytest.fixture
async def reader(postgres_url: str, app: FastAPI) -> AsyncGenerator[httpx.AsyncClient]:
    async with reader_client(postgres_url, app=app) as client:
        yield client


async def _likes(client: httpx.AsyncClient, slug: str = "a") -> int:
    response = await client.get(f"/api/v1/posts/{slug}/likes")
    assert response.status_code == 200, response.text
    likes: int = response.json()["likes"]
    return likes


async def _rows(session: AsyncSession) -> dict[str, int]:
    """How many rows each table about readers has."""
    await session.rollback()
    return {
        table: (await session.execute(text(f"SELECT count(*) FROM {table}"))).scalar_one()  # noqa: S608
        for table in ("readers", "post_likes", "post_favorites")
    }


_NO_ROWS = {"readers": 0, "post_likes": 0, "post_favorites": 0}


async def _nickname(session: AsyncSession) -> str | None:
    await session.rollback()
    nickname: str | None = (
        await session.execute(text("SELECT nickname FROM readers"))
    ).scalar_one()
    return nickname


async def test_默认关闭__404且不写库(
    postgres_url: str, db_session: AsyncSession, monkeypatch: pytest.MonkeyPatch
) -> None:
    await make_post(db_session, "a", published_at=_T)
    app = build_app(postgres_url)
    assert app.state.settings.reactions_enabled is False

    def _forbidden(*args: object, **kwargs: object) -> None:
        raise AssertionError("must not be reached while switched off")

    async with reader_client(postgres_url, app=app) as client:
        with monkeypatch.context() as patched:
            patched.setattr(TokenVerifier, "verify", _forbidden)
            patched.setattr(AsyncSession, "execute", _forbidden)
            patched.setattr(quota.KeyedWindowCounter, "take", _forbidden)
            responses = [
                await client.get("/api/v1/posts/a/likes"),
                await client.get(_mine()),
                await client.get(_FAVORITES),
                await client.get(_FAVORITES, params={"page": 0}),
                *[
                    await client.request(method, _mine(action=action), headers=headers)
                    for method in ("PUT", "DELETE")
                    for action in ("like", "favorite")
                    for headers in ({}, {"Cookie": ""}, {"Origin": "https://evil.example"})
                ],
            ]

    assert [r.status_code for r in responses] == [404] * 16
    assert await _rows(db_session) == _NO_ROWS


async def test_点赞与取消__总数3到4到3(reader: httpx.AsyncClient, db_session: AsyncSession) -> None:
    await make_post(db_session, "a", published_at=_T)
    for number in range(3):
        await reader.put(_mine(action="like"), headers=_as(f"90000000080{number}"))
    assert await _likes(reader) == 3

    liked = await reader.put(_mine(action="like"))
    assert liked.status_code == 200, liked.text
    assert liked.json() == {"liked": True, "favorited": False}
    assert liked.headers["Cache-Control"] == "private, no-store"
    assert (await reader.get(_mine())).json() == liked.json()
    assert await _likes(reader) == 4

    cancelled = await reader.delete(_mine(action="like"))
    assert cancelled.status_code == 200 and cancelled.json() == _NEITHER
    assert (await reader.get(_mine())).json() == _NEITHER
    assert await _likes(reader) == 3


async def test_读者资料不记最近操作时间__点赞再取消后updated_at不变(
    reader: httpx.AsyncClient, db_session: AsyncSession
) -> None:
    await make_post(db_session, "a", published_at=_T)
    await reader.put(_mine(action="like"))
    await reader.delete(_mine(action="like"))

    await db_session.rollback()
    times = text("SELECT created_at, updated_at FROM readers")
    created, updated = (await db_session.execute(times)).one()
    assert updated == created


async def test_公开点赞数__带ETag且不需要登录(
    reader: httpx.AsyncClient, db_session: AsyncSession
) -> None:
    await make_post(db_session, "a", published_at=_T, old_slugs=["old"])
    anonymous = {"Cookie": "", "Origin": ""}
    first = await reader.get("/api/v1/posts/a/likes", headers=anonymous)
    assert first.status_code == 200 and first.json() == {"likes": 0}
    assert first.headers["Cache-Control"] == "no-cache"
    known = {**anonymous, "If-None-Match": first.headers["ETag"]}
    assert (await reader.get("/api/v1/posts/a/likes", headers=known)).status_code == 304

    await reader.put(_mine("old", "like"))

    changed = await reader.get("/api/v1/posts/a/likes", headers=known)
    assert changed.status_code == 200 and changed.json() == {"likes": 1}
    assert await _likes(reader, "old") == 1


@pytest.mark.parametrize("action", ["like", "favorite"])
async def test_重复请求__数不变(
    reader: httpx.AsyncClient, db_session: AsyncSession, action: str
) -> None:
    await make_post(db_session, "a", published_at=_T)

    first = await reader.put(_mine(action=action))
    again = await reader.put(_mine(action=action))

    assert (first.status_code, again.status_code) == (200, 200)
    assert again.json() == first.json() == {**_NEITHER, f"{action}d": True}
    assert (await _rows(db_session))[f"post_{action}s"] == 1

    for _ in range(2):
        cancelled = await reader.delete(_mine(action=action))
        assert cancelled.status_code == 200 and cancelled.json() == _NEITHER


@pytest.mark.parametrize("action", ["like", "favorite"])
async def test_重复请求__同时到达只计一次(
    reader: httpx.AsyncClient, db_session: AsyncSession, action: str
) -> None:
    await make_post(db_session, "a", published_at=_T)
    # held until both requests wait for it
    await lock_account(db_session, READER)

    responses = await overlapped(
        db_session, reader.put(_mine(action=action)), reader.put(_mine(action=action))
    )

    assert [r.status_code for r in responses] == [200, 200]
    assert await _rows(db_session) == {**_NO_ROWS, "readers": 1, f"post_{action}s": 1}


async def test_直接调用接口__401且无写入且存在与否相同(
    reader: httpx.AsyncClient, db_session: AsyncSession
) -> None:
    await make_post(db_session, "a", published_at=_T)
    await make_post(db_session, "draft", status=PostStatus.DRAFT, published_at=None)
    responses = [
        await reader.request(method, _mine(slug, action), headers={"Cookie": ""})
        for slug in ("a", "draft", "no-such-post")
        for method, action in (
            ("GET", ""),
            ("PUT", "like"),
            ("DELETE", "like"),
            ("PUT", "favorite"),
            ("DELETE", "favorite"),
        )
    ]
    responses.append(await reader.get(_FAVORITES, headers={"Cookie": ""}))

    assert {r.status_code for r in responses} == {401}
    assert len({r.text for r in responses}) == 1
    assert await _rows(db_session) == _NO_ROWS


@pytest.mark.parametrize("slug", ["gone", "draft", "no-such-post", "bad%00slug"])
async def test_未发布的文章__404且无写入(
    reader: httpx.AsyncClient, db_session: AsyncSession, slug: str
) -> None:
    await make_post(db_session, "gone", status=PostStatus.UNPUBLISHED, published_at=_T)
    await make_post(db_session, "draft", status=PostStatus.DRAFT, published_at=None)
    never = await reader.get("/api/v1/posts/never-was/likes")
    assert never.headers["Cache-Control"] == "no-store"

    for method, path in (
        ("GET", f"/api/v1/posts/{slug}/likes"),
        ("GET", _mine(slug)),
        ("PUT", _mine(slug, "like")),
        ("DELETE", _mine(slug, "like")),
        ("PUT", _mine(slug, "favorite")),
        ("DELETE", _mine(slug, "favorite")),
    ):
        response = await reader.request(method, path)
        assert response.status_code == 404, (method, path)
        assert response.json() == never.json()
    assert await _rows(db_session) == _NO_ROWS


async def test_别人看不到(reader: httpx.AsyncClient, db_session: AsyncSession) -> None:
    await make_post(db_session, "a", published_at=_T)
    await reader.put(_mine(action="favorite"))
    await reader.put(_mine(action="like"))
    other = _as(OTHER_READER)

    assert (await reader.get(_mine(), headers=other)).json() == _NEITHER
    listed = (await reader.get(_FAVORITES, headers=other)).json()
    assert listed == {"items": [], "page": 1, "pageSize": 10, "total": 0}
    # another reader's cancel leaves it alone
    await reader.delete(_mine(action="favorite"), headers=other)
    assert (await reader.get(_mine())).json() == {"liked": True, "favorited": True}
    # no public answer has the number of favorites
    for path in ("/api/v1/posts", "/api/v1/posts/a", "/api/v1/posts/a/likes"):
        assert "favorite" not in (await reader.get(path)).text.lower()


async def test_有收藏__最新收藏的在最前且分页(
    reader: httpx.AsyncClient, db_session: AsyncSession
) -> None:
    for number in range(11):
        # published in the opposite order, so that the order cannot be that of publication
        await make_post(
            db_session, f"p{number}", title=f"第{number}篇", published_at=_T - timedelta(number)
        )
        await reader.put(_mine(f"p{number}", "favorite"))
        # the database's own clock can be set back between two writes (a container VM's is)
        await db_session.execute(
            text(
                "UPDATE post_favorites SET created_at = :at "
                "WHERE post_id = (SELECT post_id FROM post_slugs WHERE slug = :slug)"
            ),
            {"at": _T + timedelta(seconds=number), "slug": f"p{number}"},
        )
        await db_session.commit()
    await reader.put(_mine("p0", "favorite"))  # a repetition does not make it newer

    first = (await reader.get(_FAVORITES)).json()
    assert [item["slug"] for item in first["items"]] == [f"p{n}" for n in range(10, 0, -1)]
    assert (first["page"], first["pageSize"], first["total"]) == (1, 10, 11)
    assert set(first["items"][0]) == {"slug", "title", "language", "favoritedAt"}
    assert first["items"][0]["title"] == "第10篇"
    assert first["items"][0]["favoritedAt"].endswith("Z")

    second = (await reader.get(_FAVORITES, params={"page": 2})).json()
    assert [item["slug"] for item in second["items"]] == ["p0"]

    await reader.delete(_mine("p10", "favorite"))
    assert (await reader.get(_FAVORITES)).json()["total"] == 10


async def test_各处列表中英混排__收藏的每一项带它那篇的语言(
    reader: httpx.AsyncClient, db_session: AsyncSession
) -> None:
    for slug, language in (("a", "zh"), ("b", "en"), ("c", "zh")):
        await make_post(db_session, slug, published_at=_T, language=language)
        await reader.put(_mine(slug, "favorite"))

    items = (await reader.get(_FAVORITES)).json()["items"]

    assert sorted((i["slug"], i["language"]) for i in items) == [
        ("a", "zh"),
        ("b", "en"),
        ("c", "zh"),
    ]


async def test_我的收藏列表__页码越界为空且参数有上限(
    reader: httpx.AsyncClient, db_session: AsyncSession
) -> None:
    await make_post(db_session, "a", published_at=_T)
    await reader.put(_mine(action="favorite"))

    for page in (2, 10**30):
        response = await reader.get(_FAVORITES, params={"page": page, "page_size": 50})
        assert response.status_code == 200, response.text
        assert response.json() == {"items": [], "page": page, "pageSize": 50, "total": 1}
    for wrong in ({"page": 0}, {"page_size": 0}, {"page_size": 51}):
        assert (await reader.get(_FAVORITES, params=wrong)).status_code == 400


async def test_下线的文章__不在列表且标题不出现(
    reader: httpx.AsyncClient, db_session: AsyncSession
) -> None:
    await make_post(db_session, "a", published_at=_T)
    gone = await make_post(db_session, "gone", title="下线的标题", published_at=_T)
    for slug in ("a", "gone"):
        await reader.put(_mine(slug, "favorite"))
    gone.status = PostStatus.UNPUBLISHED
    await db_session.commit()

    response = await reader.get(_FAVORITES)

    assert [item["slug"] for item in response.json()["items"]] == ["a"]
    assert response.json()["total"] == 1
    assert "下线的标题" not in response.text and "gone" not in response.text


async def test_超过每分钟次数__429(
    app: FastAPI, reader: httpx.AsyncClient, db_session: AsyncSession
) -> None:
    await make_post(db_session, "a", published_at=_T)
    calls = [(m, a) for m in ("PUT", "DELETE") for a in ("like", "favorite")]
    for number in range(30):
        method, action = calls[number % 4]
        assert (await reader.request(method, _mine(action=action))).status_code == 200
    before = await _rows(db_session)

    for method, action in calls:
        refused = await reader.request(method, _mine(action=action))
        assert refused.status_code == 429
        assert refused.headers["Retry-After"] == "60"
        assert refused.headers["content-type"] == "application/problem+json"
        assert refused.json()["code"] == "reactions_busy"
        assert refused.json()["retryAfterSeconds"] == 60
    assert await _rows(db_session) == before

    # reading is not limited, nor is another account
    assert (await reader.get(_mine())).status_code == 200
    other = await reader.put(_mine(action="like"), headers=_as(OTHER_READER))
    assert other.status_code == 200
    # what the minute refused took nothing from the day's 500: 30 are used
    daily = app.state.reaction_daily_rate
    assert [daily.take(READER, _T) for _ in range(470)] == [0] * 470
    assert daily.take(READER, _T) > 0


async def test_过后恢复(app: FastAPI, reader: httpx.AsyncClient, db_session: AsyncSession) -> None:
    await make_post(db_session, "a", published_at=_T)
    for _ in range(30):
        app.state.reaction_minute_rate.take(READER, _T)
    assert (await reader.put(_mine(action="like"))).status_code == 429

    app.state.clock = lambda: _T + timedelta(seconds=60)

    assert (await reader.put(_mine(action="like"))).status_code == 200


async def test_超过24小时500次(
    app: FastAPI, reader: httpx.AsyncClient, db_session: AsyncSession
) -> None:
    await make_post(db_session, "a", published_at=_T)
    for _ in range(499):
        app.state.reaction_daily_rate.take(READER, _T)
    app.state.clock = lambda: _T + timedelta(hours=1)

    assert (await reader.put(_mine(action="like"))).status_code == 200
    refused = await reader.put(_mine(action="favorite"))

    assert refused.status_code == 429
    assert refused.headers["Retry-After"] == str(23 * 3600)
    assert (await reader.get(_mine())).json() == {"liked": True, "favorited": False}


async def test_只打开页面__取点赞状态与收藏列表后readers为空(
    reader: httpx.AsyncClient, db_session: AsyncSession
) -> None:
    await make_post(db_session, "a", published_at=_T)

    assert (await reader.get(_mine())).json() == _NEITHER
    assert (await reader.get(_FAVORITES)).json()["total"] == 0
    # nor does a cancel of what was never there add a row
    assert (await reader.delete(_mine(action="like"))).status_code == 200
    assert (await reader.delete(_mine(action="favorite"))).status_code == 200

    assert await _rows(db_session) == _NO_ROWS


@pytest.mark.parametrize("action", ["like", "favorite"])
async def test_第一次写操作__建一行(
    reader: httpx.AsyncClient, db_session: AsyncSession, action: str
) -> None:
    await make_post(db_session, "a", published_at=_T)

    await reader.put(_mine(action=action), headers=_as(READER, nickname="甲", nickname_rev=1))

    assert await _rows(db_session) == {**_NO_ROWS, "readers": 1, f"post_{action}s": 1}
    assert await _nickname(db_session) == "甲"


async def test_改昵称后_只打开我的页__署名不变(
    reader: httpx.AsyncClient, db_session: AsyncSession
) -> None:
    await make_post(db_session, "a", published_at=_T)
    await reader.put(_mine(action="like"), headers=_as(READER, nickname="旧", nickname_rev=1))
    renamed = _as(READER, nickname="新", nickname_rev=2)

    for path in (_mine(), _FAVORITES):
        assert (await reader.get(path, headers=renamed)).status_code == 200

    assert await _nickname(db_session) == "旧"


@pytest.mark.parametrize("method", ["PUT", "DELETE"])
@pytest.mark.parametrize("action", ["like", "favorite"])
async def test_改昵称后_写操作之后__署名更新(
    reader: httpx.AsyncClient, db_session: AsyncSession, method: str, action: str
) -> None:
    await make_post(db_session, "a", published_at=_T)
    await reader.put(_mine(action="like"), headers=_as(READER, nickname="旧", nickname_rev=1))

    renamed = _as(READER, nickname="新", nickname_rev=2)
    response = await reader.request(method, _mine(action=action), headers=renamed)

    assert response.status_code == 200
    assert await _nickname(db_session) == "新"


async def test_已注销的账号__401且无写入(
    reader: httpx.AsyncClient, db_session: AsyncSession
) -> None:
    await make_post(db_session, "a", published_at=_T)
    db_session.add(DeletedAccount(user_id=READER))
    await db_session.commit()

    for method in ("PUT", "DELETE"):
        for action in ("like", "favorite"):
            response = await reader.request(method, _mine(action=action))
            assert response.status_code == 401
    assert await _rows(db_session) == _NO_ROWS


async def test_已注销的账号__请求放行后才注销_401且无写入(
    reader: httpx.AsyncClient, db_session: AsyncSession
) -> None:
    await make_post(db_session, "a", published_at=_T)
    # the notice's transaction: the requests are let in before it commits, and wait for its lock
    await lock_account(db_session, READER)
    db_session.add(DeletedAccount(user_id=READER))
    await db_session.flush()

    responses = await overlapped(
        db_session,
        reader.put(_mine(action="like")),
        reader.put(_mine(action="favorite")),
        reader.delete(_mine(action="like")),
    )

    assert [r.status_code for r in responses] == [401] * 3
    assert await _rows(db_session) == _NO_ROWS


@pytest.mark.parametrize("settings", [{}, {"reactions_enabled": True}])
async def test_限流记录每分钟清除__开关关闭时也清除(
    postgres_url: str, monkeypatch: pytest.MonkeyPatch, settings: dict[str, Any]
) -> None:
    wake, slept = asyncio.Event(), asyncio.Event()
    waits: list[float] = []

    async def sleep(seconds: float) -> None:
        waits.append(seconds)
        slept.set()
        await wake.wait()
        wake.clear()

    monkeypatch.setattr(quota, "sleep", sleep)
    app = build_app(postgres_url, **settings)
    # as a later change registers its own
    later = quota.KeyedWindowCounter(5, 3600)
    app.state.account_counters.append(later)
    now = _T
    app.state.clock = lambda: now
    minute, daily = app.state.reaction_minute_rate, app.state.reaction_daily_rate

    async with app.router.lifespan_context(app), asyncio.timeout(5):
        for counter in (minute, daily, later):
            counter.take(READER, _T)

        async def next_pass() -> None:
            await slept.wait()
            slept.clear()
            wake.set()
            await slept.wait()

        now = _T + timedelta(seconds=3600)
        await next_pass()
        assert not minute._counters and not later._counters
        assert list(daily._counters) == [READER]

        now = _T + timedelta(days=1)
        await next_pass()
        assert not daily._counters
    assert set(waits) == {60}


async def test_读者数据不含邮箱__点赞收藏关注后库里只有编号与昵称(
    postgres_url: str, db_session: AsyncSession
) -> None:
    await make_profile(db_session, "curry", "站长", user_id=None)
    await make_post(db_session, "a", published_at=_T)
    email = "reader@example.com"
    used = reader_token(nickname="读者甲", nickname_rev=1, email=email)
    cookie = {"Cookie": f"cx_access={used}"}
    app = build_app(
        postgres_url,
        reactions_enabled=True,
        author_profiles_enabled=True,
        author_follows_enabled=True,
    )
    async with reader_client(postgres_url, app=app) as client:
        responses = [
            await client.put(_mine(action="like"), headers=cookie),
            await client.put(_mine(action="favorite"), headers=cookie),
            await client.put(
                "/api/v1/me/follows", json={"handle": "curry", "following": True}, headers=cookie
            ),
        ]
    assert [r.status_code for r in responses] == [200] * 3, [r.text for r in responses]

    await db_session.rollback()
    stored = {}
    for name in ("readers", "post_likes", "post_favorites", "author_follows"):
        statement = text(f"SELECT t::text FROM {name} AS t")  # noqa: S608
        stored[name] = "\n".join((await db_session.execute(statement)).scalars().all())
    # each table that is searched has the reader's row
    assert all(READER in rows for rows in stored.values())
    everything = "\n".join(stored.values())
    assert "读者甲" in everything
    for secret in (email, used, *used.split(".")[1:]):
        assert secret not in everything


# with microseconds, which the round trip through the API has to keep
_MARKED = datetime(2026, 1, 2, 3, 4, 5, 123456, tzinfo=UTC)


def _offline(action: str, reacted_at: str | datetime = _MARKED) -> str:
    moment = reacted_at if isinstance(reacted_at, str) else reacted_at.isoformat()
    return str(httpx.URL(f"{_OFFLINE}/{action}", params={"reacted_at": moment}))


async def _offline_post(
    session: AsyncSession, *kinds: type[PostLike | PostFavorite], slug: str = "gone"
) -> Post:
    """An unpublished post the reader has marked, seeded directly: no write of theirs is made."""
    post = await make_post(session, slug, status=PostStatus.UNPUBLISHED, published_at=_T)
    session.add_all(kind(post_id=post.id, user_id=READER, created_at=_MARKED) for kind in kinds)
    await session.commit()
    return post


async def test_列出下线文章上的记录__只有类型和时间(
    reader: httpx.AsyncClient, db_session: AsyncSession
) -> None:
    await make_post(db_session, "a", published_at=_T)
    gone = await make_post(db_session, "gone", title="下线的标题", published_at=_T)
    for slug in ("a", "gone"):
        for action in ("like", "favorite"):
            await reader.put(_mine(slug, action))
    gone.status = PostStatus.UNPUBLISHED
    await db_session.commit()

    response = await reader.get(_OFFLINE)

    assert response.status_code == 200, response.text
    body = response.json()
    assert (body["page"], body["pageSize"], body["total"]) == (1, 10, 2)
    assert [set(item) for item in body["items"]] == [{"kind", "reactedAt"}] * 2
    assert {item["kind"] for item in body["items"]} == {"like", "favorite"}
    assert all(item["reactedAt"].endswith("Z") for item in body["items"])
    # the feed publishes the post id beside the title and link
    for telling in ("gone", "下线的标题", str(gone.id)):
        assert telling not in response.text


async def test_单独取消一条__另一条仍在且重新发布后不计赞(
    reader: httpx.AsyncClient, db_session: AsyncSession
) -> None:
    gone = await make_post(db_session, "a", published_at=_T)
    for action in ("like", "favorite"):
        await reader.put(_mine(action=action))
    gone.status = PostStatus.UNPUBLISHED
    await db_session.commit()

    listed = (await reader.get(_OFFLINE)).json()["items"]
    at = next(item["reactedAt"] for item in listed if item["kind"] == "like")

    # exactly the string the list gave
    cancelled = await reader.delete(_offline("like", at))

    assert (cancelled.status_code, cancelled.content) == (204, b"")
    assert [item["kind"] for item in (await reader.get(_OFFLINE)).json()["items"]] == ["favorite"]
    gone.status = PostStatus.PUBLISHED
    await db_session.commit()
    assert await _likes(reader) == 0


async def test_超过10条__分页(reader: httpx.AsyncClient, db_session: AsyncSession) -> None:
    expected: list[tuple[datetime, str]] = []
    # 26 posts, each a favorite and all but the last a like: 51 records, in pairs of one moment
    for number in range(26):
        post = await make_post(
            db_session, f"p{number}", status=PostStatus.UNPUBLISHED, published_at=_T
        )
        kinds = (PostFavorite, PostLike) if number < 25 else (PostFavorite,)
        at = _T + timedelta(seconds=number)
        db_session.add_all(kind(post_id=post.id, user_id=READER, created_at=at) for kind in kinds)
        await db_session.commit()
        names = ("like", "favorite") if number < 25 else ("favorite",)
        expected = [(at, name) for name in names] + expected

    first = (await reader.get(_OFFLINE, params={"page_size": 50})).json()
    second = (await reader.get(_OFFLINE, params={"page_size": 50, "page": 2})).json()

    assert (len(first["items"]), len(second["items"])) == (50, 1)
    assert first["total"] == second["total"] == 51
    listed = [
        (datetime.fromisoformat(i["reactedAt"]), i["kind"])
        for i in first["items"] + second["items"]
    ]
    assert listed == expected
    far = await reader.get(_OFFLINE, params={"page": 10**30, "page_size": 50})
    assert far.status_code == 200, far.text
    assert far.json() == {"items": [], "page": 10**30, "pageSize": 50, "total": 51}
    for wrong in ({"page": 0}, {"page_size": 0}, {"page_size": 51}):
        assert (await reader.get(_OFFLINE, params=wrong)).status_code == 400


async def test_别人看不到也删不掉(reader: httpx.AsyncClient, db_session: AsyncSession) -> None:
    await _offline_post(db_session, PostFavorite)
    other = _as(OTHER_READER)

    listed = (await reader.get(_OFFLINE, headers=other)).json()
    assert listed == {"items": [], "page": 1, "pageSize": 10, "total": 0}
    response = await reader.delete(_offline("favorite"), headers=other)

    assert response.status_code == 204
    assert (await _rows(db_session))["post_favorites"] == 1


@pytest.mark.parametrize("action", ["like", "favorite"])
@pytest.mark.parametrize(
    "at",
    [_MARKED + timedelta(microseconds=1), _MARKED.replace(year=1), "0001-01-01T00:00:00+14:00"],
    ids=["差一微秒", "很早", "换算后超出范围"],
)
async def test_没有对应的记录__204(
    reader: httpx.AsyncClient, db_session: AsyncSession, action: str, at: str | datetime
) -> None:
    await _offline_post(db_session, PostLike, PostFavorite)

    response = await reader.delete(_offline(action, at))

    assert (response.status_code, response.content) == (204, b"")
    assert await _rows(db_session) == {**_NO_ROWS, "post_likes": 1, "post_favorites": 1}


@pytest.mark.parametrize("action", ["like", "favorite"])
async def test_时间缺失或不带时区__400记录仍在(
    reader: httpx.AsyncClient, db_session: AsyncSession, action: str
) -> None:
    await _offline_post(db_session, PostLike, PostFavorite)

    for params in ({}, {"reacted_at": "2026-01-02T03:04:05.123456"}, {"reacted_at": "x"}):
        response = await reader.delete(f"{_OFFLINE}/{action}", params=params)
        assert response.status_code == 400, params

    assert await _rows(db_session) == {**_NO_ROWS, "post_likes": 1, "post_favorites": 1}


async def test_重新发布后仍能取消(reader: httpx.AsyncClient, db_session: AsyncSession) -> None:
    gone = await _offline_post(db_session, PostLike)
    at = (await reader.get(_OFFLINE)).json()["items"][0]["reactedAt"]
    gone.status = PostStatus.PUBLISHED
    await db_session.commit()

    response = await reader.delete(_offline("like", at))

    assert response.status_code == 204
    assert await _likes(reader, "gone") == 0


async def test_下线记录_未登录401且不删(
    reader: httpx.AsyncClient, db_session: AsyncSession
) -> None:
    await _offline_post(db_session, PostLike, PostFavorite)
    anonymous = {"Cookie": ""}

    responses = [
        await reader.get(_OFFLINE, headers=anonymous),
        await reader.delete(_offline("like"), headers=anonymous),
        await reader.delete(_offline("favorite"), headers=anonymous),
    ]

    assert [r.status_code for r in responses] == [401] * 3
    assert await _rows(db_session) == {**_NO_ROWS, "post_likes": 1, "post_favorites": 1}


async def test_下线记录_别的来源403记录仍在(
    reader: httpx.AsyncClient, db_session: AsyncSession
) -> None:
    await _offline_post(db_session, PostLike, PostFavorite)
    foreign = {"Origin": "https://evil.example"}

    for action in ("like", "favorite"):
        refused = await reader.delete(_offline(action), headers=foreign)
        assert refused.status_code == 403

    assert await _rows(db_session) == {**_NO_ROWS, "post_likes": 1, "post_favorites": 1}


async def test_下线记录_超过次数429记录仍在(
    app: FastAPI, reader: httpx.AsyncClient, db_session: AsyncSession
) -> None:
    await _offline_post(db_session, PostLike, PostFavorite)
    for _ in range(30):
        app.state.reaction_minute_rate.take(READER, _T)

    for action in ("like", "favorite"):
        refused = await reader.delete(_offline(action))
        assert refused.status_code == 429
        assert refused.headers["Retry-After"] == "60"

    assert await _rows(db_session) == {**_NO_ROWS, "post_likes": 1, "post_favorites": 1}
    # reading is not limited
    assert (await reader.get(_OFFLINE)).status_code == 200


async def test_下线记录_开关关闭404(postgres_url: str, db_session: AsyncSession) -> None:
    await _offline_post(db_session, PostLike, PostFavorite)

    async with reader_client(postgres_url, app=build_app(postgres_url)) as client:
        responses = [
            await client.get(_OFFLINE),
            await client.delete(_offline("like")),
            await client.delete(_offline("favorite")),
            await client.delete(_offline("like"), headers={"Cookie": ""}),
        ]

    assert [r.status_code for r in responses] == [404] * 4
    assert await _rows(db_session) == {**_NO_ROWS, "post_likes": 1, "post_favorites": 1}


@pytest.mark.parametrize("action", ["like", "favorite"])
async def test_取消下线记录__昵称随写操作更新(
    reader: httpx.AsyncClient, db_session: AsyncSession, action: str
) -> None:
    await make_post(db_session, "a", published_at=_T)
    await reader.put(_mine(action="like"), headers=_as(READER, nickname="旧", nickname_rev=1))
    await _offline_post(db_session, PostFavorite)

    renamed = _as(READER, nickname="新", nickname_rev=2)
    assert (await reader.get(_OFFLINE, headers=renamed)).status_code == 200
    assert await _nickname(db_session) == "旧"
    response = await reader.delete(_offline(action), headers=renamed)

    assert response.status_code == 204
    assert await _nickname(db_session) == "新"


async def test_取消下线记录__不建读者资料(
    reader: httpx.AsyncClient, db_session: AsyncSession
) -> None:
    await _offline_post(db_session, PostLike, PostFavorite)

    for action in ("like", "favorite"):
        assert (await reader.delete(_offline(action))).status_code == 204

    assert await _rows(db_session) == _NO_ROWS


async def test_取消下线记录__已注销的账号401且记录仍在(
    reader: httpx.AsyncClient, db_session: AsyncSession
) -> None:
    await _offline_post(db_session, PostLike, PostFavorite)
    # the notice's transaction: the requests are let in before it commits, and wait for its lock
    await lock_account(db_session, READER)
    db_session.add(DeletedAccount(user_id=READER))
    await db_session.flush()

    responses = await overlapped(
        db_session,
        reader.delete(_offline("like")),
        reader.delete(_offline("favorite")),
    )

    assert [r.status_code for r in responses] == [401] * 2
    late = await reader.delete(_offline("like"))
    assert late.status_code == 401
    assert (await reader.get(_OFFLINE)).status_code == 401
    assert await _rows(db_session) == {**_NO_ROWS, "post_likes": 1, "post_favorites": 1}

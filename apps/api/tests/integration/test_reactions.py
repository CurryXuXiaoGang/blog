"""post-reactions: likes and favorites against a real database (design D33, D44, D46, D48, D49)."""

from __future__ import annotations

import asyncio
import json
from collections.abc import AsyncGenerator, AsyncIterator
from datetime import UTC, datetime, timedelta
from typing import Any
from urllib.parse import quote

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
from tests.integration.author_content import stored_rows
from tests.integration.overlap import overlapped
from tests.integration.posts_factory import make_post, make_profile
from tests.integration.reader_client import OTHER_READER, READER, reader_client, reader_token

_T = datetime(2026, 1, 1, 8, 0, tzinfo=UTC)
_FAVORITES = "/api/v1/me/favorites"
_OFFLINE = "/api/v1/me/offline-reactions"
_REACTIONS = "/api/v1/me/reactions"
_CANCEL = f"{_OFFLINE}/cancel"
_NEITHER = {"liked": False, "favorited": False}


def _mine(slug: str = "a") -> str:
    return f"/api/v1/me/posts/{quote(slug)}"


async def _react(
    client: httpx.AsyncClient,
    kind: str,
    *,
    on: bool = True,
    slug: str = "a",
    headers: dict[str, str] | None = None,
) -> httpx.Response:
    wanted = {"slug": slug, "kind": kind, "on": on}
    return await client.post(_REACTIONS, json=wanted, headers=headers)


async def _send(
    client: httpx.AsyncClient,
    url: str,
    content: bytes | AsyncIterator[bytes],
    headers: dict[str, str] | None = None,
) -> httpx.Response:
    """Exactly these bytes as the body, which the client could not write itself."""
    sent = {"Content-Type": "application/json"} | (headers or {})
    return await client.post(url, content=content, headers=sent)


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
                    await _react(client, action, on=on, headers=headers)
                    for on in (True, False)
                    for action in ("like", "favorite")
                    for headers in ({}, {"Cookie": ""}, {"Origin": "https://evil.example"})
                ],
            ]

    assert [r.status_code for r in responses] == [404] * 16
    assert await _rows(db_session) == _NO_ROWS


async def test_点赞与取消__总数3到4到3(reader: httpx.AsyncClient, db_session: AsyncSession) -> None:
    await make_post(db_session, "a", published_at=_T)
    for number in range(3):
        await _react(reader, "like", headers=_as(f"90000000080{number}"))
    assert await _likes(reader) == 3

    liked = await _react(reader, "like")
    assert liked.status_code == 200, liked.text
    assert liked.json() == {"liked": True, "favorited": False}
    assert liked.headers["Cache-Control"] == "private, no-store"
    assert (await reader.get(_mine())).json() == liked.json()
    assert await _likes(reader) == 4

    cancelled = await _react(reader, "like", on=False)
    assert cancelled.status_code == 200 and cancelled.json() == _NEITHER
    assert (await reader.get(_mine())).json() == _NEITHER
    assert await _likes(reader) == 3


async def test_读者资料不记最近操作时间__点赞再取消后updated_at不变(
    reader: httpx.AsyncClient, db_session: AsyncSession
) -> None:
    await make_post(db_session, "a", published_at=_T)
    await _react(reader, "like")
    await _react(reader, "like", on=False)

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

    await _react(reader, "like", slug="old")

    changed = await reader.get("/api/v1/posts/a/likes", headers=known)
    assert changed.status_code == 200 and changed.json() == {"likes": 1}
    assert await _likes(reader, "old") == 1


@pytest.mark.parametrize("action", ["like", "favorite"])
async def test_重复请求__数不变(
    reader: httpx.AsyncClient, db_session: AsyncSession, action: str
) -> None:
    await make_post(db_session, "a", published_at=_T)

    first = await _react(reader, action)
    again = await _react(reader, action)

    assert (first.status_code, again.status_code) == (200, 200)
    assert again.json() == first.json() == {**_NEITHER, f"{action}d": True}
    assert (await _rows(db_session))[f"post_{action}s"] == 1

    for _ in range(2):
        cancelled = await _react(reader, action, on=False)
        assert cancelled.status_code == 200 and cancelled.json() == _NEITHER


@pytest.mark.parametrize("action", ["like", "favorite"])
async def test_重复请求__同时到达只计一次(
    reader: httpx.AsyncClient, db_session: AsyncSession, action: str
) -> None:
    await make_post(db_session, "a", published_at=_T)
    # held until both requests wait for it
    await lock_account(db_session, READER)

    responses = await overlapped(db_session, _react(reader, action), _react(reader, action))

    assert [r.status_code for r in responses] == [200, 200]
    assert await _rows(db_session) == {**_NO_ROWS, "readers": 1, f"post_{action}s": 1}


async def test_直接调用接口__401且无写入且存在与否相同(
    reader: httpx.AsyncClient, db_session: AsyncSession
) -> None:
    await make_post(db_session, "a", published_at=_T)
    await make_post(db_session, "draft", status=PostStatus.DRAFT, published_at=None)
    anonymous = {"Cookie": ""}
    responses = [await reader.get(_FAVORITES, headers=anonymous)]
    for slug in ("a", "draft", "no-such-post"):
        responses.append(await reader.get(_mine(slug), headers=anonymous))
        for action in ("like", "favorite"):
            for on in (True, False):
                responses.append(await _react(reader, action, on=on, slug=slug, headers=anonymous))
        wrong = json.dumps({"slug": slug}).encode()
        responses.append(await _send(reader, _REACTIONS, wrong, anonymous))

    assert {r.status_code for r in responses} == {401}
    assert len({r.text for r in responses}) == 1
    assert await _rows(db_session) == _NO_ROWS


@pytest.mark.parametrize("slug", ["gone", "draft", "no-such-post", "bad\x00slug"])
async def test_未发布的文章__404且无写入(
    reader: httpx.AsyncClient, db_session: AsyncSession, slug: str
) -> None:
    await make_post(db_session, "gone", status=PostStatus.UNPUBLISHED, published_at=_T)
    await make_post(db_session, "draft", status=PostStatus.DRAFT, published_at=None)
    never = await reader.get("/api/v1/posts/never-was/likes")
    assert never.headers["Cache-Control"] == "no-store"

    responses = [
        await reader.get(f"/api/v1/posts/{quote(slug)}/likes"),
        await reader.get(_mine(slug)),
        *[
            await _react(reader, action, on=on, slug=slug)
            for action in ("like", "favorite")
            for on in (True, False)
        ],
    ]
    assert [r.status_code for r in responses] == [404] * 6
    for response in responses:
        assert response.json() == never.json()
    assert await _rows(db_session) == _NO_ROWS


async def test_别人看不到(reader: httpx.AsyncClient, db_session: AsyncSession) -> None:
    await make_post(db_session, "a", published_at=_T)
    await _react(reader, "favorite")
    await _react(reader, "like")
    other = _as(OTHER_READER)

    assert (await reader.get(_mine(), headers=other)).json() == _NEITHER
    listed = (await reader.get(_FAVORITES, headers=other)).json()
    assert listed == {"items": [], "page": 1, "pageSize": 10, "total": 0}
    # another reader's cancel leaves it alone
    await _react(reader, "favorite", on=False, headers=other)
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
        await _react(reader, "favorite", slug=f"p{number}")
        # the database's own clock can be set back between two writes (a container VM's is)
        await db_session.execute(
            text(
                "UPDATE post_favorites SET created_at = :at "
                "WHERE post_id = (SELECT post_id FROM post_slugs WHERE slug = :slug)"
            ),
            {"at": _T + timedelta(seconds=number), "slug": f"p{number}"},
        )
        await db_session.commit()
    await _react(reader, "favorite", slug="p0")  # a repetition does not make it newer

    first = (await reader.get(_FAVORITES)).json()
    assert [item["slug"] for item in first["items"]] == [f"p{n}" for n in range(10, 0, -1)]
    assert (first["page"], first["pageSize"], first["total"]) == (1, 10, 11)
    assert set(first["items"][0]) == {"slug", "title", "language", "favoritedAt"}
    assert first["items"][0]["title"] == "第10篇"
    assert first["items"][0]["favoritedAt"].endswith("Z")

    second = (await reader.get(_FAVORITES, params={"page": 2})).json()
    assert [item["slug"] for item in second["items"]] == ["p0"]

    await _react(reader, "favorite", slug="p10", on=False)
    assert (await reader.get(_FAVORITES)).json()["total"] == 10


async def test_各处列表中英混排__收藏的每一项带它那篇的语言(
    reader: httpx.AsyncClient, db_session: AsyncSession
) -> None:
    for slug, language in (("a", "zh"), ("b", "en"), ("c", "zh")):
        await make_post(db_session, slug, published_at=_T, language=language)
        await _react(reader, "favorite", slug=slug)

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
    await _react(reader, "favorite")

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
        await _react(reader, "favorite", slug=slug)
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
    calls = [(on, action) for on in (True, False) for action in ("like", "favorite")]
    for number in range(30):
        on, action = calls[number % 4]
        assert (await _react(reader, action, on=on)).status_code == 200
    before = await _rows(db_session)

    for on, action in calls:
        refused = await _react(reader, action, on=on)
        assert refused.status_code == 429
        assert refused.headers["Retry-After"] == "60"
        assert refused.headers["content-type"] == "application/problem+json"
        assert refused.json()["code"] == "reactions_busy"
        assert refused.json()["retryAfterSeconds"] == 60
    assert await _rows(db_session) == before

    # reading is not limited, nor is another account
    assert (await reader.get(_mine())).status_code == 200
    other = await _react(reader, "like", headers=_as(OTHER_READER))
    assert other.status_code == 200
    # what the minute refused took nothing from the day's 500: 30 are used
    daily = app.state.reaction_daily_rate
    assert [daily.take(READER, _T) for _ in range(470)] == [0] * 470
    assert daily.take(READER, _T) > 0


async def test_过后恢复(app: FastAPI, reader: httpx.AsyncClient, db_session: AsyncSession) -> None:
    await make_post(db_session, "a", published_at=_T)
    for _ in range(30):
        app.state.reaction_minute_rate.take(READER, _T)
    assert (await _react(reader, "like")).status_code == 429

    app.state.clock = lambda: _T + timedelta(seconds=60)

    assert (await _react(reader, "like")).status_code == 200


async def test_超过24小时500次(
    app: FastAPI, reader: httpx.AsyncClient, db_session: AsyncSession
) -> None:
    await make_post(db_session, "a", published_at=_T)
    for _ in range(499):
        app.state.reaction_daily_rate.take(READER, _T)
    app.state.clock = lambda: _T + timedelta(hours=1)

    assert (await _react(reader, "like")).status_code == 200
    refused = await _react(reader, "favorite")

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
    assert (await _react(reader, "like", on=False)).status_code == 200
    assert (await _react(reader, "favorite", on=False)).status_code == 200

    assert await _rows(db_session) == _NO_ROWS


@pytest.mark.parametrize("action", ["like", "favorite"])
async def test_第一次写操作__建一行(
    reader: httpx.AsyncClient, db_session: AsyncSession, action: str
) -> None:
    await make_post(db_session, "a", published_at=_T)

    await _react(reader, action, headers=_as(READER, nickname="甲", nickname_rev=1))

    assert await _rows(db_session) == {**_NO_ROWS, "readers": 1, f"post_{action}s": 1}
    assert await _nickname(db_session) == "甲"


async def test_改昵称后_只打开我的页__署名不变(
    reader: httpx.AsyncClient, db_session: AsyncSession
) -> None:
    await make_post(db_session, "a", published_at=_T)
    await _react(reader, "like", headers=_as(READER, nickname="旧", nickname_rev=1))
    renamed = _as(READER, nickname="新", nickname_rev=2)

    for path in (_mine(), _FAVORITES):
        assert (await reader.get(path, headers=renamed)).status_code == 200

    assert await _nickname(db_session) == "旧"


@pytest.mark.parametrize("on", [True, False])
@pytest.mark.parametrize("action", ["like", "favorite"])
async def test_改昵称后_写操作之后__署名更新(
    reader: httpx.AsyncClient, db_session: AsyncSession, on: bool, action: str
) -> None:
    await make_post(db_session, "a", published_at=_T)
    await _react(reader, "like", headers=_as(READER, nickname="旧", nickname_rev=1))

    renamed = _as(READER, nickname="新", nickname_rev=2)
    response = await _react(reader, action, on=on, headers=renamed)

    assert response.status_code == 200
    assert await _nickname(db_session) == "新"


async def test_已注销的账号__401且无写入(
    reader: httpx.AsyncClient, db_session: AsyncSession
) -> None:
    await make_post(db_session, "a", published_at=_T)
    db_session.add(DeletedAccount(user_id=READER))
    await db_session.commit()

    for on in (True, False):
        for action in ("like", "favorite"):
            response = await _react(reader, action, on=on)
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
        _react(reader, "like"),
        _react(reader, "favorite"),
        _react(reader, "like", on=False),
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
            await _react(client, "like", headers=cookie),
            await _react(client, "favorite", headers=cookie),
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


async def _cancel(
    client: httpx.AsyncClient,
    kind: str,
    reacted_at: str | datetime = _MARKED,
    headers: dict[str, str] | None = None,
) -> httpx.Response:
    moment = reacted_at if isinstance(reacted_at, str) else reacted_at.isoformat()
    return await client.post(_CANCEL, json={"kind": kind, "reactedAt": moment}, headers=headers)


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
            await _react(reader, action, slug=slug)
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
        await _react(reader, action)
    gone.status = PostStatus.UNPUBLISHED
    await db_session.commit()

    listed = (await reader.get(_OFFLINE)).json()["items"]
    at = next(item["reactedAt"] for item in listed if item["kind"] == "like")

    # exactly the string the list gave
    cancelled = await _cancel(reader, "like", at)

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
    response = await _cancel(reader, "favorite", headers=other)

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

    response = await _cancel(reader, action, at)

    assert (response.status_code, response.content) == (204, b"")
    assert await _rows(db_session) == {**_NO_ROWS, "post_likes": 1, "post_favorites": 1}


@pytest.mark.parametrize("action", ["like", "favorite"])
async def test_时间缺失或不带时区__400记录仍在(
    reader: httpx.AsyncClient, db_session: AsyncSession, action: str
) -> None:
    await _offline_post(db_session, PostLike, PostFavorite)

    for at in ({}, {"reactedAt": "2026-01-02T03:04:05.123456"}, {"reactedAt": "x"}):
        response = await reader.post(_CANCEL, json={"kind": action, **at})
        assert response.status_code == 400, at

    assert await _rows(db_session) == {**_NO_ROWS, "post_likes": 1, "post_favorites": 1}


async def test_重新发布后仍能取消(reader: httpx.AsyncClient, db_session: AsyncSession) -> None:
    gone = await _offline_post(db_session, PostLike)
    at = (await reader.get(_OFFLINE)).json()["items"][0]["reactedAt"]
    gone.status = PostStatus.PUBLISHED
    await db_session.commit()

    response = await _cancel(reader, "like", at)

    assert response.status_code == 204
    assert await _likes(reader, "gone") == 0


async def test_下线记录_未登录401且不删(
    reader: httpx.AsyncClient, db_session: AsyncSession
) -> None:
    await _offline_post(db_session, PostLike, PostFavorite)
    anonymous = {"Cookie": ""}

    responses = [
        await reader.get(_OFFLINE, headers=anonymous),
        await _cancel(reader, "like", headers=anonymous),
        await _cancel(reader, "favorite", headers=anonymous),
    ]

    assert [r.status_code for r in responses] == [401] * 3
    assert await _rows(db_session) == {**_NO_ROWS, "post_likes": 1, "post_favorites": 1}


async def test_下线记录_别的来源403记录仍在(
    reader: httpx.AsyncClient, db_session: AsyncSession
) -> None:
    await _offline_post(db_session, PostLike, PostFavorite)
    foreign = {"Origin": "https://evil.example"}

    for action in ("like", "favorite"):
        refused = await _cancel(reader, action, headers=foreign)
        assert refused.status_code == 403

    assert await _rows(db_session) == {**_NO_ROWS, "post_likes": 1, "post_favorites": 1}


async def test_下线记录_超过次数429记录仍在(
    app: FastAPI, reader: httpx.AsyncClient, db_session: AsyncSession
) -> None:
    await _offline_post(db_session, PostLike, PostFavorite)
    for _ in range(30):
        app.state.reaction_minute_rate.take(READER, _T)

    for action in ("like", "favorite"):
        refused = await _cancel(reader, action)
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
            await _cancel(client, "like"),
            await _cancel(client, "favorite"),
            await _cancel(client, "like", headers={"Cookie": ""}),
        ]

    assert [r.status_code for r in responses] == [404] * 4
    assert await _rows(db_session) == {**_NO_ROWS, "post_likes": 1, "post_favorites": 1}


@pytest.mark.parametrize("action", ["like", "favorite"])
async def test_取消下线记录__昵称随写操作更新(
    reader: httpx.AsyncClient, db_session: AsyncSession, action: str
) -> None:
    await make_post(db_session, "a", published_at=_T)
    await _react(reader, "like", headers=_as(READER, nickname="旧", nickname_rev=1))
    await _offline_post(db_session, PostFavorite)

    renamed = _as(READER, nickname="新", nickname_rev=2)
    assert (await reader.get(_OFFLINE, headers=renamed)).status_code == 200
    assert await _nickname(db_session) == "旧"
    response = await _cancel(reader, action, headers=renamed)

    assert response.status_code == 204
    assert await _nickname(db_session) == "新"


async def test_取消下线记录__不建读者资料(
    reader: httpx.AsyncClient, db_session: AsyncSession
) -> None:
    await _offline_post(db_session, PostLike, PostFavorite)

    for action in ("like", "favorite"):
        assert (await _cancel(reader, action)).status_code == 204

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
        _cancel(reader, "like"),
        _cancel(reader, "favorite"),
    )

    assert [r.status_code for r in responses] == [401] * 2
    late = await _cancel(reader, "like")
    assert late.status_code == 401
    assert (await reader.get(_OFFLINE)).status_code == 401
    assert await _rows(db_session) == {**_NO_ROWS, "post_likes": 1, "post_favorites": 1}


_WANTED: dict[str, object] = {"slug": "a", "kind": "like", "on": False}
_CANCELLED: dict[str, object] = {"kind": "like", "reactedAt": _MARKED.isoformat()}
_VALID = {_REACTIONS: _WANTED, _CANCEL: _CANCELLED}
_BODY_LIMIT = 16384


async def _marked_posts(session: AsyncSession) -> None:
    """A published and an unpublished post, each liked and kept: what the valid bodies above
    would remove."""
    post = await make_post(session, "a", published_at=_T)
    session.add_all(
        kind(post_id=post.id, user_id=READER, created_at=_MARKED)
        for kind in (PostLike, PostFavorite)
    )
    await _offline_post(session, PostLike, PostFavorite)


def _tick(app: FastAPI) -> None:
    """A minute later, so that no rate limit is met."""
    later = app.state.clock() + timedelta(minutes=1)
    app.state.clock = lambda: later


def _wrong_bodies(url: str) -> dict[str, bytes]:
    valid = _VALID[url]
    changed: dict[str, dict[str, object]] = {
        **{f"no {name}": {k: v for k, v in valid.items() if k != name} for name in valid},
        "one more": {**valid, "more": 1},
        "half a character as a name": {**valid, "\ud800": 1},
        "kind unknown": {**valid, "kind": "likes"},
        "kind null": {**valid, "kind": None},
    }
    if url == _REACTIONS:
        changed |= {f"slug {slug!r}": {**valid, "slug": slug} for slug in (1, None, ["a"])}
        changed |= {f"on {on!r}": {**valid, "on": on} for on in ("true", 1, 0, None)}
    else:
        seconds = _MARKED.timestamp()
        changed["reacted_at"] = {"kind": "like", "reacted_at": valid["reactedAt"]}
        changed |= {
            f"reactedAt {at!r}": {**valid, "reactedAt": at}
            for at in (
                # the very moment of the record, were a number taken for one
                seconds,
                str(seconds),
                1735689600,
                "1735689600",
                "1735689600.5",
                "2026-01-02T03:04:05.123456",
                "2026-01-02",
                "2026-01-02Tx",
                "x",
                None,
            )
        }
    return {
        "empty": b"",
        "broken": b"{",
        "not UTF-8": b"\xff\xfe\x00",
        "a list": json.dumps([valid]).encode(),
        **{name: json.dumps(body).encode() for name, body in changed.items()},
    }


@pytest.mark.parametrize("url", [_REACTIONS, _CANCEL])
async def test_请求内容不合要求时不保存__内容缺了多了或类型不对都是400(
    app: FastAPI, reader: httpx.AsyncClient, db_session: AsyncSession, url: str
) -> None:
    await _marked_posts(db_session)
    before = await stored_rows(db_session)

    for name, body in _wrong_bodies(url).items():
        response = await _send(reader, url, body)
        assert response.status_code == 400, (name, response.text)
        assert response.headers["content-type"] == "application/problem+json", name
        assert response.headers["cache-control"] == "private, no-store", name
        assert response.json()["status"] == 400, name
        assert await stored_rows(db_session) == before, name
        _tick(app)

    # the same body, right, does remove
    assert (await reader.post(url, json=_VALID[url])).is_success
    assert await stored_rows(db_session) != before


async def test_请求内容不合要求时不保存__文章不存在或地址太长都是同样的404(
    app: FastAPI, reader: httpx.AsyncClient, db_session: AsyncSession
) -> None:
    await _marked_posts(db_session)
    await make_post(db_session, "draft", status=PostStatus.DRAFT, published_at=None)
    before = await stored_rows(db_session)
    never = await reader.get("/api/v1/posts/never-was/likes")

    for slug in ("no-such-post", "draft", "gone", "a" * 101, "a" * 10000, "a\x00", "\ud800", ""):
        for kind in ("like", "favorite"):
            for on in (True, False):
                wanted = json.dumps({"slug": slug, "kind": kind, "on": on}).encode()
                response = await _send(reader, _REACTIONS, wanted)
                assert response.status_code == 404, ascii(slug[:101])
                assert response.json() == never.json()
        _tick(app)
    assert await stored_rows(db_session) == before


async def _in_parts(data: bytes) -> AsyncIterator[bytes]:
    """Sent without its length."""
    for start in range(0, len(data), 4096):
        yield data[start : start + 4096]


@pytest.mark.parametrize("url", [_REACTIONS, _CANCEL])
async def test_请求内容不合要求时不保存__内容过大是413(
    reader: httpx.AsyncClient, db_session: AsyncSession, url: str
) -> None:
    await _marked_posts(db_session)
    before = await stored_rows(db_session)
    # right but for its size
    most = json.dumps(_VALID[url]).encode().ljust(_BODY_LIMIT)

    for content in (most + b" ", _in_parts(most + b" ")):
        response = await _send(reader, url, content)
        assert response.status_code == 413, response.text
        assert response.headers["content-type"] == "application/problem+json"
    assert await stored_rows(db_session) == before

    assert (await _send(reader, url, most)).is_success


@pytest.mark.parametrize("url", [_REACTIONS, _CANCEL])
async def test_请求内容不合要求时不保存__先认人再看内容(
    postgres_url: str, reader: httpx.AsyncClient, db_session: AsyncSession, url: str
) -> None:
    await _marked_posts(db_session)
    before = await stored_rows(db_session)
    valid = json.dumps(_VALID[url]).encode()
    most = valid.ljust(_BODY_LIMIT)
    too_large = most + b" "
    anonymous, foreign = {"Cookie": ""}, {"Origin": "https://evil.example"}

    async def answers(client: httpx.AsyncClient, headers: dict[str, str]) -> set[tuple[int, bytes]]:
        bodies = (valid, b"{", b"{}", b"{".ljust(_BODY_LIMIT), most, _in_parts(too_large))
        sent = [await _send(client, url, body, headers) for body in bodies]
        # a length over the limit is refused before anybody is looked at, as everywhere under /me
        announced = await _send(client, url, too_large, headers)
        assert announced.status_code == 413, announced.text
        return {(response.status_code, response.content) for response in sent}

    ((status, _),) = await answers(reader, anonymous)
    assert status == 401
    ((status, _),) = await answers(reader, foreign)
    assert status == 403
    async with reader_client(postgres_url, app=build_app(postgres_url)) as off:
        refused = [await answers(off, headers) for headers in ({}, anonymous, foreign)]
    ((status, _),) = set().union(*refused)
    assert status == 404
    assert await stored_rows(db_session) == before


async def test_点赞收藏的请求网址不含文章__旧网址404且不写不删(
    reader: httpx.AsyncClient, db_session: AsyncSession
) -> None:
    await _marked_posts(db_session)
    await make_post(db_session, "b", published_at=_T)
    before = await stored_rows(db_session)
    at = {"reacted_at": _MARKED.isoformat()}

    responses = [
        *[await reader.put(f"{_mine('b')}/{action}") for action in ("like", "favorite")],
        *[await reader.delete(f"{_mine('a')}/{action}") for action in ("like", "favorite")],
        *[
            await reader.delete(f"{_OFFLINE}/{action}", params=at)
            for action in ("like", "favorite")
        ],
    ]

    assert [r.status_code for r in responses] == [404] * 6
    assert await stored_rows(db_session) == before

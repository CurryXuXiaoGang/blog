"""author-follows: following, both lists and the public switch fields, against a real database."""

from __future__ import annotations

import asyncio
import json
import logging
import uuid
from collections.abc import AsyncGenerator, Generator, Iterator
from contextlib import contextmanager
from datetime import UTC, datetime, timedelta
from typing import Any

import httpx
import pytest
from fastapi import FastAPI
from sqlalchemy import Engine, event, text
from sqlalchemy.ext.asyncio import AsyncSession

from app.content.models import Post, PostStatus
from app.core.quota.slots import Places
from app.core.readers.models import DeletedAccount
from tests.auth_keys import jwks, sign
from tests.integration.admin_client import (
    AUTHOR,
    JWK,
    KEY,
    SITE,
    WRITER_B,
    add_writer,
    build_app,
    same_app_client,
    token,
)
from tests.integration.posts_factory import make_post, make_profile
from tests.integration.reader_client import OTHER_READER, READER, reader_client, reader_token
from tests.service_logs import served, traces_of

# WRITER of admin_client is the same account as READER, so the authors here are others
_LINYI = WRITER_B
_DRAFTER = "900000000654"
_T = datetime(2026, 1, 1, 8, 0, tzinfo=UTC)
_FOLLOWS = "/api/v1/me/follows"
_STATE = "/api/v1/me/follows/state"
_FEED = "/api/v1/me/follows/posts"
_REACTIONS = "/api/v1/me/reactions"
_NOBODY = {"following": False, "self": False}
_FOLLOWED = {"following": True, "self": False}


def _as(sub: str, **claims: object) -> dict[str, str]:
    return {"Cookie": f"cx_access={reader_token(sub, **claims)}"}


def _app(postgres_url: str) -> FastAPI:
    app = build_app(postgres_url, author_profiles_enabled=True, author_follows_enabled=True)
    # held still, so that no rate window closes during a test
    app.state.clock = lambda: _T
    return app


@pytest.fixture
def app(postgres_url: str) -> FastAPI:
    return _app(postgres_url)


@pytest.fixture
async def reader(postgres_url: str, app: FastAPI) -> AsyncGenerator[httpx.AsyncClient]:
    async with reader_client(postgres_url, app=app) as client:
        yield client


@pytest.fixture
async def authors(db_session: AsyncSession) -> dict[str, Post]:
    """The site owner and a writer with a published post each, and one with only a draft."""
    await make_profile(db_session, "curry", "站长", user_id=None)
    await make_profile(db_session, "linyi", "林一", user_id=_LINYI)
    await make_profile(db_session, "drafter", "草稿人", user_id=_DRAFTER)
    await make_post(
        db_session, "draft", status=PostStatus.DRAFT, published_at=None, user_id=_DRAFTER
    )
    return {
        "curry": await make_post(db_session, "owners", published_at=_T),
        "linyi": await make_post(db_session, "linyis", published_at=_T, user_id=_LINYI),
    }


async def _follow(
    client: httpx.AsyncClient, handle: str = "linyi", following: bool = True, **kwargs: Any
) -> httpx.Response:
    return await client.put(_FOLLOWS, json={"handle": handle, "following": following}, **kwargs)


async def _state(client: httpx.AsyncClient, handle: str = "linyi", **kwargs: Any) -> httpx.Response:
    return await client.post(_STATE, json={"handle": handle}, **kwargs)


async def _rows(session: AsyncSession, table: str = "author_follows") -> int:
    await session.rollback()
    count: int = (await session.execute(text(f"SELECT count(*) FROM {table}"))).scalar_one()  # noqa: S608
    return count


@pytest.mark.parametrize("handle", ["linyi", "curry"])
async def test_关注和取消关注__关注再取消(
    reader: httpx.AsyncClient,
    db_session: AsyncSession,
    authors: dict[str, Post],
    handle: str,
) -> None:
    created = text("SELECT created_at FROM author_follows")
    assert (await _state(reader, handle)).json() == _NOBODY

    first = await _follow(reader, handle)
    assert (first.status_code, first.json()) == (200, _FOLLOWED), first.text
    assert first.headers["Cache-Control"] == "private, no-store"
    await db_session.rollback()
    at = (await db_session.execute(created)).scalar_one()
    again = await _follow(reader, handle)
    assert (again.status_code, again.json()) == (200, _FOLLOWED)
    await db_session.rollback()
    assert (await db_session.execute(created)).scalar_one() == at
    assert (await _state(reader, handle)).json() == _FOLLOWED

    for _ in range(2):
        cancelled = await _follow(reader, handle, following=False)
        assert (cancelled.status_code, cancelled.json()) == (200, _NOBODY)
        assert await _rows(db_session) == 0
    assert (await _state(reader, handle)).json() == _NOBODY


@pytest.mark.parametrize(
    ("sub", "handle"), [(_LINYI, "linyi"), (AUTHOR, "curry")], ids=["作者", "站长"]
)
async def test_关注和取消关注__自己(
    reader: httpx.AsyncClient,
    db_session: AsyncSession,
    authors: dict[str, Post],
    sub: str,
    handle: str,
) -> None:
    refused = await _follow(reader, handle, headers=_as(sub))

    assert refused.status_code == 409, refused.text
    assert refused.json()["code"] == "follow_self"
    assert await _rows(db_session) == 0
    assert await _rows(db_session, "readers") == 0
    state = await _state(reader, handle, headers=_as(sub))
    assert state.json() == {"following": False, "self": True}


@pytest.mark.parametrize("handle", ["drafter", "no-such-author", "lin\x00yi", "Linyi"])
async def test_关注和取消关注__不存在(
    reader: httpx.AsyncClient,
    db_session: AsyncSession,
    authors: dict[str, Post],
    handle: str,
) -> None:
    for send in (_follow, _state):
        never = await send(reader, "never-was")
        answer = await send(reader, handle)
        assert (never.status_code, answer.status_code) == (404, 404), answer.text
        assert answer.content == never.content
        assert answer.headers["Cache-Control"] == never.headers["Cache-Control"]
    assert await _rows(db_session) == 0
    assert await _rows(db_session, "readers") == 0


@pytest.mark.parametrize("following", ["true", 1, 0, None])
async def test_关注和取消关注__要不要关注只收布尔值(
    reader: httpx.AsyncClient,
    db_session: AsyncSession,
    authors: dict[str, Post],
    following: object,
) -> None:
    response = await reader.put(_FOLLOWS, json={"handle": "linyi", "following": following})

    assert response.status_code == 400, response.text
    assert await _rows(db_session) == 0


def test_关注和取消关注__带正文的两个接口写明超时与过大(app: FastAPI) -> None:
    paths = app.openapi()["paths"]
    for operation in (paths[_FOLLOWS]["put"], paths[_STATE]["post"]):
        assert {"408", "413"} <= set(operation["responses"])


async def test_关注和取消关注__文章全下线后仍能取消(
    reader: httpx.AsyncClient, db_session: AsyncSession, authors: dict[str, Post]
) -> None:
    await _follow(reader, "linyi")
    await _follow(reader, "curry")
    authors["linyi"].status = PostStatus.UNPUBLISHED
    await db_session.commit()

    cancelled = await _follow(reader, "linyi", following=False)

    assert (cancelled.status_code, cancelled.json()) == (200, _NOBODY), cancelled.text
    # the other author's stays
    assert await _rows(db_session) == 1
    for handle in ("linyi", "drafter", "no-such-author", "lin\x00yi", "Linyi"):
        answer = await _follow(reader, handle, following=False)
        assert (answer.status_code, answer.json()) == (200, _NOBODY), handle
    assert await _rows(db_session) == 1


async def test_只读不建读者资料__读状态与取消没关注过的作者(
    reader: httpx.AsyncClient, db_session: AsyncSession, authors: dict[str, Post]
) -> None:
    assert (await _state(reader)).status_code == 200
    assert (await _follow(reader, following=False)).status_code == 200

    assert await _rows(db_session, "readers") == 0


async def test_只读不建读者资料__第一次关注建一行且取消更新昵称(
    reader: httpx.AsyncClient, db_session: AsyncSession, authors: dict[str, Post]
) -> None:
    nickname = text("SELECT nickname FROM readers")
    await _follow(reader, headers=_as(READER, nickname="旧", nickname_rev=1))
    await db_session.rollback()
    assert (await db_session.execute(nickname)).scalar_one() == "旧"

    renamed = _as(READER, nickname="新", nickname_rev=2)
    await _state(reader, headers=renamed)
    await db_session.rollback()
    assert (await db_session.execute(nickname)).scalar_one() == "旧"
    await _follow(reader, following=False, headers=renamed)
    await db_session.rollback()
    assert (await db_session.execute(nickname)).scalar_one() == "新"


async def test_关注和取消关注__读状态不写库不计次数(
    app: FastAPI,
    reader: httpx.AsyncClient,
    db_session: AsyncSession,
    authors: dict[str, Post],
) -> None:
    for _ in range(31):
        assert (await _state(reader)).status_code == 200
    assert await _rows(db_session, "readers") == 0
    assert (await _follow(reader)).status_code == 200
    assert (await reader.get(_STATE)).status_code == 405

    # every place for writing is taken by others
    app.state.write_places = Places(3, 4, wait_seconds=0.05)
    for other in ("a", "b", "c", "d"):
        assert await app.state.write_places.enter(other)
    refused = await _state(reader)
    assert refused.status_code == 429, refused.text
    assert refused.json()["code"] == "too_fast"


def _put(client: httpx.AsyncClient, headers: dict[str, str]) -> Any:
    return _follow(client, headers=headers)


def _post(client: httpx.AsyncClient, headers: dict[str, str]) -> Any:
    return _state(client, headers=headers)


@pytest.mark.parametrize("send", [_put, _post], ids=["关注", "读状态"])
async def test_关注和取消关注__不要两步验证与来源(
    reader: httpx.AsyncClient, db_session: AsyncSession, authors: dict[str, Post], send: Any
) -> None:
    foreign = await send(reader, {"Origin": "https://evil.example"})
    anonymous = await send(reader, {"Cookie": ""})
    assert (foreign.status_code, anonymous.status_code) == (403, 401)
    assert await _rows(db_session) == 0
    # the reader's token carries no amr
    assert (await send(reader, {})).status_code == 200

    await db_session.execute(text("DELETE FROM author_follows"))
    db_session.add(DeletedAccount(user_id=READER))
    await db_session.commit()
    assert (await send(reader, {})).status_code == 401
    assert await _rows(db_session) == 0


async def test_关注的频率限制__超过每分钟次数(
    app: FastAPI,
    reader: httpx.AsyncClient,
    db_session: AsyncSession,
    authors: dict[str, Post],
) -> None:
    for number in range(30):
        assert (await _follow(reader, following=number % 2 == 0)).status_code == 200

    # the 30th was a cancel: nothing is followed, and stays so
    refused = await _follow(reader)
    assert refused.status_code == 429, refused.text
    assert refused.headers["Retry-After"] == "60"
    assert refused.json()["code"] == "follows_busy"
    assert refused.json()["retryAfterSeconds"] == 60
    assert await _rows(db_session) == 0
    assert (await _state(reader)).json() == _NOBODY

    # what the minute refused took nothing from the day's 200: 30 are used
    for _ in range(169):
        app.state.follow_daily_rate.take(READER, _T)
    app.state.clock = lambda: _T + timedelta(hours=1)
    assert (await _follow(reader)).status_code == 200
    over = await _follow(reader, following=False)
    assert over.status_code == 429
    assert over.headers["Retry-After"] == str(23 * 3600)
    assert (await _state(reader)).json() == _FOLLOWED
    assert app.state.follow_minute_rate in app.state.account_counters
    assert app.state.follow_daily_rate in app.state.account_counters


async def test_关注的频率限制__与点赞分开算(
    postgres_url: str, db_session: AsyncSession, authors: dict[str, Post]
) -> None:
    app = build_app(
        postgres_url,
        author_profiles_enabled=True,
        author_follows_enabled=True,
        reactions_enabled=True,
    )
    app.state.clock = lambda: _T
    async with reader_client(postgres_url, app=app) as client:
        for _ in range(30):
            assert (await client.post(_REACTIONS, json=_liked("owners"))).status_code == 200
        assert (await client.post(_REACTIONS, json=_liked("owners"))).status_code == 429

        assert (await _follow(client)).status_code == 200


@pytest.mark.parametrize(
    "settings",
    [{"author_profiles_enabled": True}, {"author_follows_enabled": True}, {}],
    ids=["只开资料", "只开关注", "都不开"],
)
async def test_关注默认关闭__默认关闭(
    postgres_url: str, monkeypatch: pytest.MonkeyPatch, settings: dict[str, Any]
) -> None:
    async def nothing(*args: object) -> None:
        await asyncio.Event().wait()

    # the background purge is not what these requests do
    monkeypatch.setattr("app.main.run_cleanup", nothing)
    async with reader_client(postgres_url, app=build_app(postgres_url, **settings)) as client:
        with _statements() as statements:
            responses = [
                await client.request(method, path, headers=headers, content=body)
                for method, path in (
                    ("PUT", _FOLLOWS),
                    ("POST", _STATE),
                    ("GET", _FOLLOWS),
                    ("GET", _FEED),
                )
                for headers in ({}, {"Cookie": ""}, {"Origin": "https://evil.example"})
                for body in (b'{"handle": "curry", "following": true}', b"{")
            ]

    assert [r.status_code for r in responses] == [404] * 24
    assert statements == []


def _liked(slug: str) -> dict[str, object]:
    return {"slug": slug, "kind": "like", "on": True}


def _day(day: int) -> datetime:
    return datetime(2026, 2, day, 8, 0, tzinfo=UTC)


async def _feed(client: httpx.AsyncClient, **kwargs: Any) -> dict[str, Any]:
    response = await client.get(_FEED, **kwargs)
    assert response.status_code == 200, response.text
    assert response.headers["Cache-Control"] == "private, no-store"
    body: dict[str, Any] = response.json()
    return body


def _slugs(page: dict[str, Any]) -> list[str]:
    return [item["slug"] for item in page["items"]]


@contextmanager
def _statements() -> Iterator[list[str]]:
    """Every statement sent to the database meanwhile."""
    sent: list[str] = []

    def record(conn: object, cursor: object, statement: str, *args: object) -> None:
        sent.append(statement)

    event.listen(Engine, "before_cursor_execute", record)
    try:
        yield sent
    finally:
        event.remove(Engine, "before_cursor_execute", record)


async def test_喜欢__只列关注的人(postgres_url: str, db_session: AsyncSession) -> None:
    await make_profile(db_session, "curry", "站长", user_id=None)
    await make_profile(db_session, "jia", "甲", user_id=_LINYI)
    await make_profile(db_session, "yi", "乙", user_id=_DRAFTER)
    for slug, day, owner, status in (
        ("owners-old", 1, None, PostStatus.PUBLISHED),
        ("jias-old", 2, _LINYI, PostStatus.PUBLISHED),
        ("yis", 3, _DRAFTER, PostStatus.PUBLISHED),
        ("owners-new", 4, None, PostStatus.PUBLISHED),
        ("jias-new", 5, _LINYI, PostStatus.PUBLISHED),
        ("jias-offline", 6, _LINYI, PostStatus.UNPUBLISHED),
        ("jias-draft", 7, _LINYI, PostStatus.DRAFT),
    ):
        await make_post(
            db_session,
            slug,
            status=status,
            published_at=None if status == PostStatus.DRAFT else _day(day),
            # updated in the opposite order, which must not matter
            updated_at=_day(28 - day),
            user_id=owner,
            tags=["索引"],
        )
    app = build_app(
        postgres_url,
        author_profiles_enabled=True,
        author_follows_enabled=True,
        reactions_enabled=True,
        view_count_enabled=True,
    )
    async with reader_client(postgres_url, app=app) as client:
        nothing = await _feed(client)
        assert nothing == {"items": [], "page": 1, "pageSize": 10, "total": 0, "followed": 0}
        for handle in ("curry", "jia"):
            assert (await _follow(client, handle)).status_code == 200
        assert (await client.post(_REACTIONS, json=_liked("jias-old"))).status_code == 200
        assert (await client.post("/api/v1/posts/owners-new/views")).status_code == 204

        feed = await _feed(client)
        assert _slugs(feed) == ["jias-new", "owners-new", "jias-old", "owners-old"]
        assert (feed["total"], feed["followed"], feed["pageSize"]) == (4, 2, 10)
        public = {i["slug"]: i for i in (await client.get("/api/v1/posts")).json()["items"]}
        assert feed["items"] == [public[slug] for slug in _slugs(feed)]

        assert (await _follow(client, "jia", following=False)).status_code == 200
        after = await _feed(client)
        assert _slugs(after) == ["owners-new", "owners-old"]
        assert (after["total"], after["followed"]) == (2, 1)
        # the public list takes no such filter
        unfiltered = await client.get("/api/v1/posts", params={"followed_by": READER})
        assert unfiltered.json()["total"] == 5


async def test_喜欢__翻页不重不漏且同一发布时间跨页(
    reader: httpx.AsyncClient, db_session: AsyncSession
) -> None:
    await make_profile(db_session, "linyi", "林一", user_id=_LINYI)
    for day in range(11, 2, -1):
        await make_post(db_session, f"day-{day}", published_at=_day(day), user_id=_LINYI)
    # the lower id first, so that neither insertion order nor chance gives the expected one
    for number in (1, 2):
        await make_post(
            db_session,
            f"tied-{number}",
            published_at=_day(1),
            user_id=_LINYI,
            post_id=uuid.UUID(int=number),
        )
    await _follow(reader)

    with _statements() as sent:
        first = await _feed(reader)
    second = await _feed(reader, params={"page": 2})
    # the answers below come out right without the id too, as long as an index happens to give
    # that order
    assert any("ORDER BY posts.published_at DESC, posts.id DESC" in one for one in sent)

    assert _slugs(first) == [*(f"day-{day}" for day in range(11, 2, -1)), "tied-2"]
    assert _slugs(second) == ["tied-1"]
    assert (first["total"], second["total"], second["page"]) == (11, 11, 2)
    for page in (3, 10**18):
        beyond = await _feed(reader, params={"page": page})
        assert (beyond["items"], beyond["total"], beyond["followed"]) == ([], 11, 1)
    assert (await reader.get(_FEED, params={"page": 0})).status_code == 400


async def _followed_at(session: AsyncSession, handle: str, at: datetime) -> None:
    await session.execute(
        text(
            "UPDATE author_follows SET created_at = :at WHERE author_id ="
            " (SELECT id FROM author_profiles WHERE handle = :handle)"
        ),
        {"at": at, "handle": handle},
    )
    await session.commit()


async def test_管理关注的人__列表(
    reader: httpx.AsyncClient, db_session: AsyncSession, authors: dict[str, Post]
) -> None:
    for day, handle in ((2, "curry"), (1, "linyi")):
        await _follow(reader, handle)
        await _followed_at(db_session, handle, _day(day))
    authors["linyi"].status = PostStatus.UNPUBLISHED
    await db_session.commit()

    listed = await reader.get(_FOLLOWS)

    assert listed.status_code == 200, listed.text
    assert listed.headers["Cache-Control"] == "private, no-store"
    assert listed.json() == {
        "items": [
            {
                "handle": "curry",
                "name": "站长",
                "followedAt": "2026-02-02T08:00:00Z",
                "published": True,
            },
            {
                "handle": "linyi",
                "name": "林一",
                "followedAt": "2026-02-01T08:00:00Z",
                "published": False,
            },
        ],
        "page": 1,
        "pageSize": 10,
        "total": 2,
    }
    other = (await reader.get(_FOLLOWS, headers=_as(OTHER_READER))).json()
    assert (other["items"], other["total"]) == ([], 0)
    assert (await _feed(reader, headers=_as(OTHER_READER)))["followed"] == 0
    for params in ({"page": 0}, {"page_size": 0}, {"page_size": 51}):
        assert (await reader.get(_FOLLOWS, params=params)).status_code == 400, params


async def test_管理关注的人__同一关注时间翻页不重不漏(
    reader: httpx.AsyncClient, db_session: AsyncSession
) -> None:
    handles = [f"author-{number}" for number in range(5)]
    for number, handle in enumerate(handles):
        owner = f"90000000070{number}"
        await make_profile(db_session, handle, handle, user_id=owner)
        await make_post(db_session, f"by-{number}", published_at=_T, user_id=owner)
        await _follow(reader, handle)
    await db_session.execute(text("UPDATE author_follows SET created_at = :at"), {"at": _T})
    await db_session.commit()

    with _statements() as sent:
        pages = [
            (await reader.get(_FOLLOWS, params={"page": page, "page_size": 2})).json()
            for page in (1, 2, 3)
        ]
    # ties may come out right by chance, so the unique column is looked for too
    tiebreaker = "ORDER BY author_follows.created_at DESC, author_follows.author_id DESC"
    assert any(tiebreaker in one for one in sent)

    assert sorted(item["handle"] for page in pages for item in page["items"]) == handles
    assert [page["total"] for page in pages] == [5, 5, 5]
    beyond = await reader.get(_FOLLOWS, params={"page": 10**18})
    assert (beyond.status_code, beyond.json()["items"]) == (200, [])


async def test_只读不建读者资料__两个列表(
    reader: httpx.AsyncClient, db_session: AsyncSession, authors: dict[str, Post]
) -> None:
    assert (await reader.get(_FOLLOWS)).status_code == 200
    await _feed(reader)

    assert await _rows(db_session, "readers") == 0


async def test_关注只有本人知道__另一位读者的读取与取消和删除都碰不到(
    postgres_url: str, db_session: AsyncSession, authors: dict[str, Post]
) -> None:
    app = build_app(
        postgres_url,
        author_profiles_enabled=True,
        author_follows_enabled=True,
        reactions_enabled=True,
    )
    other = _as(OTHER_READER)
    rows = text(
        "SELECT p.handle, f.created_at FROM author_follows f"
        " JOIN author_profiles p ON p.id = f.author_id WHERE f.user_id = :user_id"
    )

    async def kept() -> dict[str, datetime]:
        await db_session.rollback()
        found = await db_session.execute(rows, {"user_id": READER})
        return {handle: at for handle, at in found}

    async with reader_client(postgres_url, app=app) as client:
        for handle in ("linyi", "curry"):
            assert (await _follow(client, handle)).status_code == 200
        assert (await _follow(client, "curry", headers=other)).status_code == 200
        mine = await kept()

        for headers, handles, slugs in (
            (other, ["curry"], ["owners"]),
            ({}, ["curry", "linyi"], ["linyis", "owners"]),
        ):
            listed = (await client.get(_FOLLOWS, headers=headers)).json()
            assert sorted(item["handle"] for item in listed["items"]) == handles
            assert listed["total"] == len(handles)
            feed = await _feed(client, headers=headers)
            assert sorted(_slugs(feed)) == slugs
            assert (feed["total"], feed["followed"]) == (len(slugs), len(handles))
            exported = (await client.get("/api/v1/me/export", headers=headers)).json()
            assert sorted(item["handle"] for item in exported["follows"]) == handles

        assert (await _state(client, "linyi", headers=other)).json() == _NOBODY
        assert (await _state(client, "curry", headers=other)).json() == _FOLLOWED
        assert (await _state(client, "linyi")).json() == _FOLLOWED

        # the second of these was never followed by the one who cancels
        for handle in ("curry", "linyi"):
            cancelled = await _follow(client, handle, following=False, headers=other)
            assert cancelled.status_code == 200
            assert await kept() == mine, handle

        assert (await _follow(client, "curry", headers=other)).status_code == 200
        assert (await client.delete("/api/v1/me/data", headers=other)).status_code == 204
        assert await kept() == mine
        assert await _rows(db_session) == 2


def _keys(value: object) -> set[str]:
    if isinstance(value, dict):
        return set(value) | {key for item in value.values() for key in _keys(item)}
    if isinstance(value, list):
        return {key for item in value for key in _keys(item)}
    return set()


async def test_关注只有本人知道__别人看不到(
    postgres_url: str, db_session: AsyncSession, authors: dict[str, Post]
) -> None:
    # every public number is switched on, so that a count of followers would have somewhere to show,
    # and writing is open, so that the writer has pages of their own to look at
    app = build_app(
        postgres_url,
        open_writing=True,
        author_follows_enabled=True,
        reactions_enabled=True,
        view_count_enabled=True,
    )
    async with reader_client(postgres_url, app=app) as reader:
        await _assert_nobody_is_told(app, reader, db_session)


async def _assert_nobody_is_told(
    app: FastAPI, reader: httpx.AsyncClient, db_session: AsyncSession
) -> None:
    await add_writer(db_session, _LINYI)
    # 甲 has a reader's row already, so that following 乙 changes nothing but the follow
    assert (await _follow(reader, "curry")).status_code == 200
    claims = {"aud": "blog-owner", "type": "owner.query", "sub": AUTHOR, "amr": ...}
    console = {"Authorization": f"Bearer {sign(KEY, 'admin', **claims)}", "Cookie": ""}

    async def told() -> list[tuple[str, int, str]]:
        answers = []
        async with (
            same_app_client(app, sub=_LINYI) as writer,
            same_app_client(app, sub=AUTHOR) as owner,
        ):
            for client in (writer, owner):
                for path in (
                    "/api/v1/authors",
                    "/api/v1/authors/linyi",
                    "/api/v1/posts",
                    "/api/v1/posts/linyis",
                    "/api/v1/admin/posts",
                    "/api/v1/admin/profile",
                ):
                    response = await client.get(path)
                    answers.append((path, response.status_code, response.text))
        base = "/api/v1/internal/owner"
        for response in (
            await reader.get(f"{base}/overview", headers=console),
            await reader.post(f"{base}/users", json={"ids": [_LINYI]}, headers=console),
            await reader.post(f"{base}/user", json={"id": _LINYI}, headers=console),
            await reader.get(_FOLLOWS, headers=_as(OTHER_READER)),
            await reader.get(_FEED, headers=_as(OTHER_READER)),
        ):
            answers.append((response.url.path, response.status_code, response.text))
        return answers

    # the console asked about the follower's own account: apart, as one answer repeats that id
    async def about_the_follower() -> list[tuple[int, str]]:
        base = "/api/v1/internal/owner"
        answers = [
            await reader.post(f"{base}/users", json={"ids": [READER]}, headers=console),
            await reader.post(f"{base}/user", json={"id": READER}, headers=console),
        ]
        return [(response.status_code, response.text) for response in answers]

    before, of_the_follower = await told(), await about_the_follower()
    assert (await _follow(reader, "linyi")).status_code == 200
    after = await told()
    assert [status for status, _ in of_the_follower] == [200, 200]
    assert await about_the_follower() == of_the_follower

    assert [status for _, status, _ in after] == [200] * len(after)
    # not even a number moved
    assert after == before
    for path, _, answer in after:
        assert READER not in answer, path
        assert not [key for key in _keys(json.loads(answer)) if "follower" in key.lower()], path


@pytest.fixture
def _restore_log_level() -> Generator[None]:
    level = logging.getLogger().level
    yield
    logging.getLogger().setLevel(level)


@pytest.mark.usefixtures("_restore_log_level")
async def test_关注只有本人知道__日志(
    postgres_url: str, authors: dict[str, Post], capsys: pytest.CaptureFixture[str]
) -> None:
    app = build_app(
        postgres_url, author_profiles_enabled=True, author_follows_enabled=True, log_level="DEBUG"
    )
    serve_keys = httpx.MockTransport(lambda _: httpx.Response(200, json=jwks(JWK)))
    # a real server, so that its access log is searched too
    async with served(app) as client, httpx.AsyncClient(transport=serve_keys) as keys:
        assert (await client.get("/healthz")).status_code == 200
        app.state.token_verifier.http = keys
        assert logging.getLogger().level == logging.DEBUG
        client.headers.update({"Cookie": f"cx_access={token(mfa=False, sub=READER)}"})
        client.headers.update({"Origin": SITE})
        responses = [
            await _follow(client),
            await _state(client),
            await client.get(_FOLLOWS),
            await client.get(_FEED),
            await _follow(client, following=False),
        ]

    assert [r.status_code for r in responses] == [200] * 5
    assert responses[2].json()["items"][0]["handle"] == "linyi"
    captured = capsys.readouterr()
    logged = captured.out + captured.err
    # the search looks at the real thing
    assert _FEED in logged and _STATE in logged
    for word in ("linyi", "林一", READER):
        assert traces_of(word, logged) == [], word


def test_关注只有本人知道__网址里没有作者(app: FastAPI) -> None:
    """Holds for addresses added later too."""
    paths = {
        path: operations
        for path, operations in app.openapi()["paths"].items()
        if path.startswith(_FOLLOWS) or path in ("/api/v1/me/export", "/api/v1/me/data")
    }

    assert {_FOLLOWS, _STATE, _FEED, "/api/v1/me/export", "/api/v1/me/data"} <= set(paths)
    for path, operations in paths.items():
        assert "{" not in path
        for operation in operations.values():
            query = {p["name"] for p in operation.get("parameters", []) if p["in"] == "query"}
            assert query <= {"page", "page_size"}, path


@pytest.mark.parametrize("on", [True, False], ids=["开", "关"])
async def test_喜欢__公开接口给出开没开(
    postgres_url: str, db_session: AsyncSession, authors: dict[str, Post], on: bool
) -> None:
    app = build_app(postgres_url, author_profiles_enabled=True, author_follows_enabled=on)
    async with reader_client(postgres_url, app=app, cookie=None) as client:
        listed = (await client.get("/api/v1/posts")).json()
        nobody = (await client.get("/api/v1/posts", params={"author": "Not A Handle"})).json()
        linyi = (await client.get("/api/v1/authors/linyi")).json()
        drafter = await client.get("/api/v1/authors/drafter")
        every = (await client.get("/api/v1/authors")).json()["items"]

    assert (listed["following"], nobody["following"]) == (on, on)
    # a writer with nothing published has no page to follow them from
    assert (linyi["followable"], drafter.status_code) == (on, 404)
    assert all("followable" not in author for author in every)


async def test_关注默认关闭__打开后又关上(
    postgres_url: str, db_session: AsyncSession, authors: dict[str, Post]
) -> None:
    async with reader_client(postgres_url, app=_app(postgres_url)) as on:
        for handle in ("curry", "linyi"):
            assert (await _follow(on, handle)).status_code == 200

    off = build_app(postgres_url)
    assert off.state.settings.follows_on is False
    async with reader_client(postgres_url, app=off) as client:
        assert (await client.get(_FOLLOWS)).status_code == 404
        exported = (await client.get("/api/v1/me/export")).json()
        assert sorted(item["handle"] for item in exported["follows"]) == ["curry", "linyi"]

        assert (await client.delete("/api/v1/me/data")).status_code == 204

    assert await _rows(db_session) == 0

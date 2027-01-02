"""author-follows: following, unfollowing and the button's state, against a real database."""

from __future__ import annotations

import asyncio
from collections.abc import AsyncGenerator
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
from tests.integration.admin_client import AUTHOR, WRITER_B, build_app
from tests.integration.posts_factory import make_post, make_profile
from tests.integration.reader_client import READER, reader_client, reader_token

# WRITER of admin_client is the same account as READER, so the authors here are others
_LINYI = WRITER_B
_DRAFTER = "900000000654"
_T = datetime(2026, 1, 1, 8, 0, tzinfo=UTC)
_FOLLOWS = "/api/v1/me/follows"
_STATE = "/api/v1/me/follows/state"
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
            assert (await client.put("/api/v1/me/posts/owners/like")).status_code == 200
        assert (await client.put("/api/v1/me/posts/owners/like")).status_code == 429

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
    statements: list[str] = []

    def record(conn: object, cursor: object, statement: str, *args: object) -> None:
        statements.append(statement)

    async with reader_client(postgres_url, app=build_app(postgres_url, **settings)) as client:
        event.listen(Engine, "before_cursor_execute", record)
        try:
            responses = [
                await client.request(method, path, headers=headers, content=body)
                for method, path in (("PUT", _FOLLOWS), ("POST", _STATE))
                for headers in ({}, {"Cookie": ""}, {"Origin": "https://evil.example"})
                for body in (b'{"handle": "curry", "following": true}', b"{")
            ]
        finally:
            event.remove(Engine, "before_cursor_execute", record)

    assert [r.status_code for r in responses] == [404] * 12
    assert statements == []

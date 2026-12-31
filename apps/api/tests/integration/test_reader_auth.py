"""Who the readers' API serves, and what is kept about a reader and when."""

from __future__ import annotations

import asyncio
import json
import time
from collections.abc import AsyncIterator

import httpx
import pytest
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.core.auth import Identity
from app.core.errors import UnauthorizedError
from app.core.readers import (
    begin_write,
    clean_nickname,
    ensure_reader,
    find_reader,
    is_deleted,
    lock_account,
    refresh_nickname,
)
from app.core.readers.models import DeletedAccount, Reader
from tests.integration.admin_client import SITE
from tests.integration.reader_client import (
    OTHER_READER,
    PROBE,
    READER,
    probe_app,
    reader_client,
    reader_token,
)

_NO_STORE = "private, no-store"
_LIMIT = 16384


@pytest.fixture
def sessions(db_session: AsyncSession) -> async_sessionmaker[AsyncSession]:
    """More sessions on the database of db_session, for requests that overlap."""
    return async_sessionmaker(bind=db_session.bind, expire_on_commit=False)


def _identity(nickname: str | None = None, rev: int = 0, sub: str = READER) -> Identity:
    return Identity(sub=sub, mfa=False, nickname=nickname, nickname_rev=rev)


async def _readers(session: AsyncSession) -> list[tuple[str, str | None, int]]:
    rows = await session.execute(
        select(Reader.user_id, Reader.nickname, Reader.nickname_rev).order_by(Reader.user_id)
    )
    found = [(row.user_id, row.nickname, row.nickname_rev) for row in rows]
    await session.rollback()
    return found


def _assert_refused(response: httpx.Response, status: int, code: str) -> None:
    assert response.status_code == status, response.text
    assert response.headers["content-type"].startswith("application/problem+json")
    assert response.json()["code"] == code
    assert response.headers["cache-control"] == _NO_STORE
    assert READER not in response.text


async def test_读者接口不要求两步验证(postgres_url: str) -> None:
    async with reader_client(postgres_url, app=probe_app(postgres_url)) as client:
        reader = await client.get(PROBE)
        author_only = await client.get("/api/v1/admin/posts")

    assert (reader.status_code, reader.json()) == (200, {"known": False})
    _assert_refused(author_only, 403, "mfa_required")


@pytest.mark.parametrize(
    "headers",
    [
        {},
        {"Cookie": f"cx_access={reader_token(exp=int(time.time()) - 60)}"},
        {"Cookie": "cx_access=not-a-token"},
        {"Authorization": f"Bearer {reader_token()}"},
    ],
    ids=["不带cx_access", "过期令牌", "无法解析", "只用Authorization"],
)
async def test_读者接口__未登录或令牌无效401(
    postgres_url: str, db_session: AsyncSession, headers: dict[str, str]
) -> None:
    async with reader_client(postgres_url, app=probe_app(postgres_url), cookie=None) as client:
        _assert_refused(await client.get(PROBE, headers=headers), 401, "unauthenticated")
        _assert_refused(await client.put(PROBE, headers=headers), 401, "unauthenticated")

    assert await _readers(db_session) == []


async def test_读者接口的响应不被缓存(postgres_url: str) -> None:
    async with reader_client(postgres_url, app=probe_app(postgres_url)) as client:
        responses = [
            await client.get(PROBE),
            await client.put(PROBE),
            await client.post(PROBE, json={}),
            await client.get("/api/v1/me/nothing"),
            await client.patch(PROBE),
            await client.post(PROBE, content=b" " * (_LIMIT + 1)),
            await client.get(f"{PROBE}/boom"),
        ]
        public = await client.get("/api/v1/posts")

    assert [r.status_code for r in responses] == [200, 204, 400, 404, 405, 413, 500]
    for response in responses:
        assert response.headers["cache-control"] == _NO_STORE, response.status_code
    assert public.headers["cache-control"] == "no-cache"


@pytest.mark.parametrize("method", ["PUT", "DELETE", "POST"])
@pytest.mark.parametrize(
    "origin", ["https://curryxu.com", "https://mysecretary.curryxu.com", "null", None, f"{SITE}/"]
)
async def test_跨站写请求__403(
    postgres_url: str, db_session: AsyncSession, method: str, origin: str | None
) -> None:
    app = probe_app(postgres_url)
    async with reader_client(postgres_url, app=app, origin=origin) as client:
        written = await client.request(method, PROBE)
        read = await client.get(PROBE)

    _assert_refused(written, 403, "origin_not_allowed")
    assert read.status_code == 200
    assert await _readers(db_session) == []


async def _chunks(data: bytes) -> AsyncIterator[bytes]:
    for start in range(0, len(data), 1000):
        yield data[start : start + 1000]


@pytest.mark.parametrize("announced", [True, False], ids=["带长度", "分块不带长度"])
async def test_读者接口__请求体超过16KB返回413(postgres_url: str, announced: bool) -> None:
    def body(size: int) -> bytes | AsyncIterator[bytes]:
        data = json.dumps({"text": ""}).encode().ljust(size)
        return data if announced else _chunks(data)

    json_type = {"Content-Type": "application/json"}
    async with reader_client(postgres_url, app=probe_app(postgres_url)) as client:
        at_limit = await client.post(PROBE, content=body(_LIMIT), headers=json_type)
        too_large = await client.post(PROBE, content=body(_LIMIT + 1), headers=json_type)

    assert at_limit.status_code == 204, at_limit.text
    assert too_large.status_code == 413
    assert too_large.headers["content-type"].startswith("application/problem+json")
    assert too_large.headers["cache-control"] == _NO_STORE
    assert too_large.json()["detail"] == "提交的内容过大"


@pytest.mark.parametrize("content", [b"{", b"\xff\xfe\x00"], ids=["坏JSON", "非UTF8"])
async def test_读者接口__拒绝先于解析请求体(postgres_url: str, content: bytes) -> None:
    async with reader_client(postgres_url, app=probe_app(postgres_url), cookie=None) as client:
        response = await client.post(
            PROBE, content=content, headers={"Content-Type": "application/json"}
        )

    _assert_refused(response, 401, "unauthenticated")


async def test_旧凭据再写入__已注销账号的读写都401(
    postgres_url: str, db_session: AsyncSession
) -> None:
    db_session.add(DeletedAccount(user_id=READER))
    await db_session.commit()

    async with reader_client(postgres_url, app=probe_app(postgres_url)) as client:
        for method in ("GET", "PUT", "DELETE"):
            _assert_refused(await client.request(method, PROBE), 401, "unauthenticated")
        other = await client.put(
            PROBE, headers={"Cookie": f"cx_access={reader_token(OTHER_READER)}"}
        )

    assert other.status_code == 204
    assert await _readers(db_session) == [(OTHER_READER, None, 0)]


async def test_旧凭据再写入__鉴权之后才注销的写操作也401(
    sessions: async_sessionmaker[AsyncSession], db_session: AsyncSession
) -> None:
    """The erasure holds the lock; a write already past the first check waits, then is refused."""
    async with sessions() as erasure, sessions() as writing:
        await lock_account(erasure, READER)
        assert not await is_deleted(writing, READER)
        write = asyncio.create_task(begin_write(writing, READER))
        done, _ = await asyncio.wait([write], timeout=0.5)
        assert not done

        async with sessions() as other:  # another account is not kept waiting
            await asyncio.wait_for(begin_write(other, OTHER_READER), 5)

        erasure.add(DeletedAccount(user_id=READER))
        await erasure.commit()
        with pytest.raises(UnauthorizedError) as refused:
            await asyncio.wait_for(write, 5)

    assert refused.value.extra == {"code": "unauthenticated"}
    assert READER not in str(refused.value)


async def test_只读不建读者资料__GET后没有任何行(
    postgres_url: str, db_session: AsyncSession
) -> None:
    cookie = reader_token(nickname="甲", nickname_rev=1)
    async with reader_client(postgres_url, app=probe_app(postgres_url), cookie=cookie) as client:
        assert (await client.get(PROBE)).json() == {"known": False}
        assert await _readers(db_session) == []
        # nor does a cancel make a row
        assert (await client.delete(PROBE)).status_code == 204
        assert await _readers(db_session) == []

        # the first write does, and a later read leaves the nickname alone
        assert (await client.put(PROBE)).status_code == 204
        assert await _readers(db_session) == [(READER, "甲", 1)]
        renamed = {"Cookie": f"cx_access={reader_token(nickname='乙', nickname_rev=2)}"}
        assert (await client.get(PROBE, headers=renamed)).json() == {"known": True}
        assert await _readers(db_session) == [(READER, "甲", 1)]
        assert (await client.delete(PROBE, headers=renamed)).status_code == 204
        assert await _readers(db_session) == [(READER, "乙", 2)]


async def test_改昵称后__按修改次数更新(db_session: AsyncSession) -> None:
    reader = await ensure_reader(db_session, _identity("甲", 3))
    await db_session.commit()

    await refresh_nickname(db_session, reader, _identity("旧名", 2))
    assert (reader.nickname, reader.nickname_rev) == ("甲", 3)
    await refresh_nickname(db_session, reader, _identity("乙", 4))
    assert (reader.nickname, reader.nickname_rev) == ("乙", 4)
    # the same count again: the token is as new as what is kept
    await refresh_nickname(db_session, reader, _identity("丙", 4))
    assert (reader.nickname, reader.nickname_rev) == ("丙", 4)
    # taken away at the account
    await refresh_nickname(db_session, reader, _identity(None, 5))
    await db_session.commit()

    assert await _readers(db_session) == [(READER, None, 5)]


async def test_改昵称后__已有读者再写操作时更新(db_session: AsyncSession) -> None:
    first = await ensure_reader(db_session, _identity("甲", 1))
    again = await ensure_reader(db_session, _identity("乙", 2))
    stale = await ensure_reader(db_session, _identity("甲", 1))
    other = await ensure_reader(db_session, _identity("甲", 1, sub=OTHER_READER))
    await db_session.commit()

    assert first.id == again.id == stale.id != other.id
    assert (stale.nickname, stale.nickname_rev) == ("乙", 2)
    assert await _readers(db_session) == [(READER, "乙", 2), (OTHER_READER, "甲", 1)]


async def test_第一次写操作__同时到达只建一行(
    sessions: async_sessionmaker[AsyncSession], db_session: AsyncSession
) -> None:
    async def write(rev: int) -> object:
        async with sessions() as session:
            reader = await ensure_reader(session, _identity(f"名{rev}", rev))
            await asyncio.sleep(0.05)
            await session.commit()
            return reader.id

    ids = await asyncio.gather(*(write(rev) for rev in (2, 4, 1, 3)))

    assert len(set(ids)) == 1
    assert await _readers(db_session) == [(READER, "名4", 4)]


async def test_读者资料只按本人账号读取(db_session: AsyncSession) -> None:
    await ensure_reader(db_session, _identity("甲", 1))
    await db_session.commit()

    mine = await find_reader(db_session, READER)
    assert mine is not None and mine.user_id == READER
    assert await find_reader(db_session, OTHER_READER) is None


@pytest.mark.parametrize(
    ("claimed", "kept"),
    [
        (None, None),
        ("  甲  ", "甲"),
        ("\u3000甲 乙\u00a0", "甲 乙"),
        ("甲\n\t\x00\x7f\x85乙", "甲乙"),
        ("\x00 甲 \x00", "甲"),
        ("\u202e甲\u2066", "甲"),
        ("\ud800甲", "甲"),
        ("👩\u200d💻", "👩\u200d💻"),
        ("", None),
        (" \n\x00 ", None),
        ("字" * 40, "字" * 40),
        ("字" * 41, "字" * 40),
        ("字" * 39 + " 尾", "字" * 39),
    ],
)
async def test_昵称清洗(db_session: AsyncSession, claimed: str | None, kept: str | None) -> None:
    assert clean_nickname(claimed) == kept
    # and that is what is stored, by either way in
    reader = await ensure_reader(db_session, _identity(claimed, 1))
    assert reader.nickname == kept
    await refresh_nickname(db_session, reader, _identity("别的", 2))
    await refresh_nickname(db_session, reader, _identity(claimed, 3))
    await db_session.commit()
    assert await _readers(db_session) == [(READER, kept, 3)]


async def test_登录服务不可达__读者接口503(postgres_url: str) -> None:
    def down(_: httpx.Request) -> httpx.Response:
        raise httpx.ConnectTimeout("timed out")

    app = probe_app(postgres_url)
    async with (
        reader_client(postgres_url, app=app) as client,
        httpx.AsyncClient(transport=httpx.MockTransport(down)) as keys,
    ):
        app.state.token_verifier.http = keys
        _assert_refused(await client.get(PROBE), 503, "auth_unavailable")

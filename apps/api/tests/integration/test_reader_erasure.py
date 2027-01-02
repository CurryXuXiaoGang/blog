"""reader-data: what a deleted account's notice removes, and the marker it leaves (design D37,
D46)."""

from __future__ import annotations

import asyncio
import logging
import time
from collections.abc import AsyncGenerator, Iterator
from datetime import UTC, datetime, timedelta

import httpx
import pytest
from fastapi import FastAPI
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from app.content.follows.models import AuthorFollow
from app.content.interactions import cleanup
from app.content.interactions.models import PostFavorite, PostLike
from app.core.readers import Reader, lock_account
from app.core.readers.models import DeletedAccount
from app.core.readers.repositories import purge_deleted_accounts
from tests.auth_keys import make_keypair, sign
from tests.integration.admin_client import KEY, build_app
from tests.integration.overlap import overlapped
from tests.integration.posts_factory import make_post, make_profile
from tests.integration.reader_client import OTHER_READER, READER, reader_client, reader_token

_T = datetime(2026, 1, 1, 8, 0, tzinfo=UTC)
_NOTICES = "/api/v1/internal/account-events"
_REACTIONS = "/api/v1/me/reactions"
_LIKED = {"slug": "a", "kind": "like", "on": True}
_TABLES = ("readers", "post_likes", "post_favorites", "author_follows", "deleted_accounts")
_KEPT = {**dict.fromkeys(_TABLES, 1), "deleted_accounts": 0}
_ERASED = {**dict.fromkeys(_TABLES, 0), "deleted_accounts": 1}
_AUTHOR_ID = "900000000655"
_OTHER_KEY, _ = make_keypair("admin")


def _claims(**claims: object) -> dict[str, object]:
    return {"aud": "blog-events", "type": "account.deleted", "sub": READER, "jti": "e1", **claims}


def _bearer(value: str) -> dict[str, str]:
    # as the login service calls: no cookie, no Origin
    return {"Authorization": f"Bearer {value}", "Cookie": "", "Origin": ""}


def _notice(**claims: object) -> dict[str, str]:
    return _bearer(sign(KEY, "admin", **_claims(**claims)))


@pytest.fixture(autouse=True)
def _restore_log_level() -> Iterator[None]:
    level = logging.getLogger().level
    yield
    logging.getLogger().setLevel(level)


@pytest.fixture
def app(postgres_url: str) -> FastAPI:
    # every route about a reader is switched on, so that each of them has to refuse
    return build_app(
        postgres_url,
        reactions_enabled=True,
        open_writing=True,
        author_follows_enabled=True,
        log_level="DEBUG",
    )


@pytest.fixture
async def client(postgres_url: str, app: FastAPI) -> AsyncGenerator[httpx.AsyncClient]:
    async with reader_client(postgres_url, app=app) as client:
        yield client


async def _keep(session: AsyncSession, *user_ids: str, blocked_at: datetime | None = None) -> None:
    """Post "a", which each of the accounts likes and has as a favorite, by an author each of
    them follows."""
    await make_profile(session, "linyi", "林一", user_id=_AUTHOR_ID)
    author = await session.scalar(text("SELECT id FROM author_profiles WHERE handle = 'linyi'"))
    post = await make_post(session, "a", published_at=_T, user_id=_AUTHOR_ID)
    for user_id in user_ids:
        session.add(Reader(user_id=user_id, nickname="昵称", blocked_at=blocked_at))
        session.add(PostLike(post_id=post.id, user_id=user_id))
        session.add(PostFavorite(post_id=post.id, user_id=user_id))
        session.add(AuthorFollow(user_id=user_id, author_id=author))
    await session.commit()


async def _rows(session: AsyncSession, user_id: str = READER) -> dict[str, int]:
    await session.rollback()
    return {
        table: (
            await session.execute(
                text(f"SELECT count(*) FROM {table} WHERE user_id = :user"),  # noqa: S608
                {"user": user_id},
            )
        ).scalar_one()
        for table in _TABLES
    }


async def test_收到通知__数据全部消失含封禁(
    client: httpx.AsyncClient, db_session: AsyncSession
) -> None:
    await _keep(db_session, READER, OTHER_READER, blocked_at=_T)

    response = await client.post(_NOTICES, headers=_notice())

    assert (response.status_code, response.content) == (204, b"")
    assert await _rows(db_session) == _ERASED
    assert await _rows(db_session, OTHER_READER) == _KEPT
    assert (await client.get("/api/v1/posts/a/likes")).json() == {"likes": 1}


async def test_收到通知__点赞收藏关闭时也清除(postgres_url: str, db_session: AsyncSession) -> None:
    await _keep(db_session, READER)
    app = build_app(postgres_url)
    assert app.state.settings.reactions_enabled is False

    async with reader_client(postgres_url, app=app) as client:
        assert (await client.post(_NOTICES, headers=_notice())).status_code == 204

    assert await _rows(db_session) == _ERASED


async def test_重复通知__204且日志无账号编号(
    client: httpx.AsyncClient, db_session: AsyncSession, caplog: pytest.LogCaptureFixture
) -> None:
    await _keep(db_session, READER)
    assert logging.getLogger().level == logging.DEBUG
    marked = text("SELECT user_id, created_at, updated_at FROM deleted_accounts")

    assert (await client.post(_NOTICES, headers=_notice())).status_code == 204
    first = (await db_session.execute(marked)).all()
    # the same one, and another about the same account
    for notice in (_notice(), _notice(jti="e2")):
        again = await client.post(_NOTICES, headers=notice)
        assert (again.status_code, again.content) == (204, b"")

    assert await _rows(db_session) == _ERASED
    assert (await db_session.execute(marked)).all() == first
    assert caplog.records
    assert READER not in caplog.text + "".join(str(vars(record)) for record in caplog.records)


async def test_收到通知__有读者行时记一条日志_只含读者行编号与动作(
    client: httpx.AsyncClient, db_session: AsyncSession, caplog: pytest.LogCaptureFixture
) -> None:
    await _keep(db_session, READER)
    reader_id = await db_session.scalar(text("SELECT id FROM readers"))
    assert logging.getLogger().level == logging.DEBUG
    notice = _notice(jti="event-7f3a")

    # the second finds no row, and says nothing
    for _ in range(2):
        assert (await client.post(_NOTICES, headers=notice)).status_code == 204

    logged = [r for r in caplog.records if r.name == cleanup.__name__]
    assert [(r.levelname, r.getMessage()) for r in logged] == [
        ("INFO", f"reader: id={reader_id} action=account_deleted")
    ]
    everything = caplog.text + "".join(str(vars(record)) for record in caplog.records)
    for secret in (READER, "event-7f3a", notice["Authorization"].removeprefix("Bearer ")):
        assert secret not in everything


async def test_收到通知__没有读者行时不记日志(
    client: httpx.AsyncClient, db_session: AsyncSession, caplog: pytest.LogCaptureFixture
) -> None:
    assert (await client.post(_NOTICES, headers=_notice())).status_code == 204

    assert (await _rows(db_session))["deleted_accounts"] == 1
    assert [r for r in caplog.records if r.name == cleanup.__name__] == []


async def test_重复通知__同时到达(client: httpx.AsyncClient, db_session: AsyncSession) -> None:
    await _keep(db_session, READER)
    # held until both wait for it
    await lock_account(db_session, READER)

    responses = await overlapped(
        db_session, *(client.post(_NOTICES, headers=_notice(jti=jti)) for jti in ("e1", "e2"))
    )

    assert [r.status_code for r in responses] == [204, 204]
    assert await _rows(db_session) == _ERASED


async def test_账号注销后清除数据__含关注(postgres_url: str, db_session: AsyncSession) -> None:
    await _keep(db_session, READER, OTHER_READER)
    # switched off: the erasure does not ask
    app = build_app(postgres_url)
    assert app.state.settings.follows_on is False

    async with reader_client(postgres_url, app=app) as client:
        for _ in range(2):
            assert (await client.post(_NOTICES, headers=_notice())).status_code == 204

    assert await _rows(db_session) == _ERASED
    assert await _rows(db_session, OTHER_READER) == _KEPT


@pytest.mark.parametrize("follow_first", [True, False], ids=["关注在前", "注销在前"])
async def test_账号注销后清除数据__与关注同时到_不留数据(
    client: httpx.AsyncClient, db_session: AsyncSession, follow_first: bool
) -> None:
    await make_profile(db_session, "linyi", "林一", user_id=_AUTHOR_ID)
    await make_post(db_session, "a", published_at=_T, user_id=_AUTHOR_ID)
    follow = client.put("/api/v1/me/follows", json={"handle": "linyi", "following": True})
    notice = client.post(_NOTICES, headers=_notice())

    responses = await overlapped(
        db_session,
        *((follow, notice) if follow_first else (notice, follow)),
        table="author_follows",
    )

    assert [r.status_code for r in responses] == ([200, 204] if follow_first else [204, 401])
    assert await _rows(db_session) == _ERASED


@pytest.mark.parametrize("like_first", [True, False])
async def test_收到通知__与进行中的点赞同时_不留数据(
    client: httpx.AsyncClient, db_session: AsyncSession, like_first: bool
) -> None:
    await _keep(db_session)
    # both are let in, then wait for the account's lock, which they get in the order they came
    await lock_account(db_session, READER)
    like = client.post(_REACTIONS, json=_LIKED)
    notice = client.post(_NOTICES, headers=_notice())

    responses = await overlapped(db_session, *((like, notice) if like_first else (notice, like)))

    assert [r.status_code for r in responses] == ([200, 204] if like_first else [204, 401])
    assert await _rows(db_session) == _ERASED


async def test_收到通知__一项清理失败则全部撤回_重发后完成(
    app: FastAPI, client: httpx.AsyncClient, db_session: AsyncSession
) -> None:
    await _keep(db_session, READER)
    seen: list[int] = []

    async def failing(session: AsyncSession, account_id: str) -> None:
        # runs after the readers' cleanup, in its transaction
        count = await session.scalar(text("SELECT count(*) FROM readers"))
        seen.append(-1 if count is None else count)
        raise RuntimeError("cleanup failed")

    app.state.account_cleanups.append(failing)
    assert (await client.post(_NOTICES, headers=_notice())).status_code == 500
    assert seen == [0]
    assert await _rows(db_session) == _KEPT

    app.state.account_cleanups.remove(failing)
    assert (await client.post(_NOTICES, headers=_notice())).status_code == 204
    assert await _rows(db_session) == _ERASED


@pytest.mark.parametrize(
    "wrong",
    [
        {"key": _OTHER_KEY},
        {"iss": "https://evil.example"},
        {"aud": "curryxu"},
        {"type": "account.created"},
        {"exp": int(time.time()) - 3600},
    ],
    ids=["签名", "签发方", "受众", "类型", "过期"],
)
async def test_伪造或过期的通知__401且什么都没删(
    client: httpx.AsyncClient, db_session: AsyncSession, wrong: dict[str, object]
) -> None:
    await _keep(db_session, READER)
    claims = dict(wrong)
    key = _OTHER_KEY if claims.pop("key", None) else KEY

    response = await client.post(_NOTICES, headers=_bearer(sign(key, "admin", **_claims(**claims))))

    assert response.status_code == 401
    assert await _rows(db_session) == _KEPT


async def test_旧凭据再写入__401(
    app: FastAPI, client: httpx.AsyncClient, db_session: AsyncSession
) -> None:
    await _keep(db_session, READER)
    calls = [
        (method, path.replace("{slug}", "a"))
        for path, operations in app.openapi()["paths"].items()
        if path.startswith("/api/v1/me/")
        for method in operations
    ]
    assert set(calls) == {
        ("get", "/api/v1/me/posts/a"),
        ("post", _REACTIONS),
        ("get", "/api/v1/me/favorites"),
        ("get", "/api/v1/me/offline-reactions"),
        ("post", "/api/v1/me/offline-reactions/cancel"),
        ("get", "/api/v1/me/follows"),
        ("put", "/api/v1/me/follows"),
        ("post", "/api/v1/me/follows/state"),
        ("get", "/api/v1/me/follows/posts"),
        ("get", "/api/v1/me/export"),
        ("delete", "/api/v1/me/data"),
        ("post", "/api/v1/me/writing"),
    }
    old = {"Cookie": f"cx_access={reader_token(nickname='昵称', nickname_rev=9)}"}
    # the token is good until the notice comes
    assert (await client.get("/api/v1/me/favorites", headers=old)).status_code == 200

    assert (await client.post(_NOTICES, headers=_notice())).status_code == 204

    for method, path in calls:
        response = await client.request(method, path, headers=old)
        assert response.status_code == 401, (method, path)
        assert response.json()["code"] == "unauthenticated"
    assert await _rows(db_session) == _ERASED


async def test_注销标记只存账号编号和时间__表的列恰为三个(
    client: httpx.AsyncClient, db_session: AsyncSession
) -> None:
    before = datetime.now(UTC) - timedelta(minutes=5)
    assert (await client.post(_NOTICES, headers=_notice())).status_code == 204

    row = (await db_session.execute(text("SELECT * FROM deleted_accounts"))).mappings().one()

    assert set(row) == {"user_id", "created_at", "updated_at"}
    assert row["user_id"] == READER
    assert before < row["created_at"] == row["updated_at"]


@pytest.mark.parametrize(("hours", "removed"), [(23, 0), (25, 1)], ids=["不满一天", "超过一天"])
async def test_每日清理__只删超过一天的标记(
    db_session: AsyncSession, hours: int, removed: int
) -> None:
    db_session.add(DeletedAccount(user_id=READER, created_at=_T - timedelta(hours=hours)))
    db_session.add(DeletedAccount(user_id=OTHER_READER, created_at=_T))
    await db_session.commit()

    assert await purge_deleted_accounts(db_session, _T) == removed
    await db_session.commit()

    assert (await _rows(db_session))["deleted_accounts"] == 1 - removed
    assert (await _rows(db_session, OTHER_READER))["deleted_accounts"] == 1


async def test_每日清理__启动时一次之后每天_开关关闭时也运行_出错不停止(
    postgres_url: str,
    db_session: AsyncSession,
    monkeypatch: pytest.MonkeyPatch,
    caplog: pytest.LogCaptureFixture,
) -> None:
    wake, slept = asyncio.Event(), asyncio.Event()
    waits: list[float] = []

    async def sleep(seconds: float) -> None:
        waits.append(seconds)
        slept.set()
        await wake.wait()
        wake.clear()

    async def next_pass() -> None:
        slept.clear()
        wake.set()
        await slept.wait()

    monkeypatch.setattr(cleanup, "sleep", sleep)
    db_session.add(DeletedAccount(user_id=READER, created_at=_T - timedelta(hours=25)))
    db_session.add(DeletedAccount(user_id=OTHER_READER, created_at=_T))
    await db_session.commit()
    app = build_app(postgres_url)
    now = _T
    app.state.clock = lambda: now

    async with app.router.lifespan_context(app), asyncio.timeout(10):
        await slept.wait()
        assert (await _rows(db_session))["deleted_accounts"] == 0
        assert (await _rows(db_session, OTHER_READER))["deleted_accounts"] == 1

        def broken() -> datetime:
            raise RuntimeError(READER)

        app.state.clock = broken
        await next_pass()
        app.state.clock = lambda: _T + timedelta(hours=25)
        await next_pass()
        assert (await _rows(db_session, OTHER_READER))["deleted_accounts"] == 0

    assert waits == [86400] * 3
    logged = [r.getMessage() for r in caplog.records if r.name == cleanup.__name__]
    assert logged == ["deleted accounts: purge failed error=RuntimeError"]
    assert READER not in caplog.text


async def test_每日清理__数据库连不上时应用照常启动和关闭(
    monkeypatch: pytest.MonkeyPatch, caplog: pytest.LogCaptureFixture
) -> None:
    slept = asyncio.Event()

    async def sleep(seconds: float) -> None:
        slept.set()
        await asyncio.Event().wait()

    monkeypatch.setattr(cleanup, "sleep", sleep)
    app = build_app("postgresql+psycopg://user:pass@127.0.0.1:1/db")

    async with asyncio.timeout(10), app.router.lifespan_context(app):
        await slept.wait()
        transport = httpx.ASGITransport(app=app)
        async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
            assert (await client.get("/healthz")).status_code == 200

    logged = [r.getMessage() for r in caplog.records if r.name == cleanup.__name__]
    assert logged == ["deleted accounts: purge failed error=OperationalError"]

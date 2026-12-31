"""Account deletion notices from the login service (integration-curryxu)."""

from __future__ import annotations

import logging
import time
from collections.abc import AsyncIterator, Callable, Iterator
from contextlib import AbstractAsyncContextManager
from datetime import UTC, datetime

import httpx
import pytest
from fastapi import FastAPI
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from tests.auth_keys import jwks, make_keypair, sign
from tests.integration.admin_client import JWK, KEY, admin_client, build_app, token
from tests.integration.posts_factory import make_post

_URL = "/api/v1/internal/account-events"
_SUB = "900000000789"
_JTI = "event-5f0c2a9e"
_OTHER_KEY, _ = make_keypair("admin")


def _event(kid: str = "admin", **claims: object) -> str:
    merged = {"aud": "blog-events", "type": "account.deleted", "sub": _SUB, "jti": _JTI, **claims}
    return sign(KEY, kid, **merged)


def _bearer(value: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {value}"}


def _notices(postgres_url: str, app: FastAPI) -> AbstractAsyncContextManager[httpx.AsyncClient]:
    # the login service calls from its server: no browser cookie, no Origin
    return admin_client(postgres_url, app=app, cookie=None, origin=None)


@pytest.fixture(autouse=True)
def _restore_log_level() -> Iterator[None]:
    level = logging.getLogger().level
    yield
    logging.getLogger().setLevel(level)


@pytest.fixture
async def _drop_probe(db_session: AsyncSession) -> AsyncIterator[None]:
    yield
    await db_session.rollback()
    await db_session.execute(text("DROP TABLE IF EXISTS account_probe"))
    await db_session.commit()


async def _write(session: AsyncSession, note: str) -> None:
    await session.execute(text("CREATE TABLE IF NOT EXISTS account_probe (note text)"))
    await session.execute(text("INSERT INTO account_probe VALUES (:note)"), {"note": note})


async def test_接收账号注销通知__合格通知与同一通知重复到达(postgres_url: str) -> None:
    app = build_app(postgres_url)
    notice = _bearer(_event())

    async with _notices(postgres_url, app) as client:
        answers = [
            await client.post(_URL, headers=notice),
            await client.post(_URL, headers=notice),
            await client.post(_URL, headers={**notice, "Origin": "https://evil.example"}),
            # the scheme is case-insensitive, and the body is never read
            await client.post(
                _URL,
                headers={"Authorization": f"bEARER {_event()}"},
                content=b"x" * (2 * 1024 * 1024),
            ),
        ]

    assert [(a.status_code, a.content) for a in answers] == [(204, b"")] * 4


# builds the Authorization header of each refused notice; tokens are signed when the case runs
_REFUSED: dict[str, Callable[[], str | None]] = {
    "没有令牌": lambda: None,
    "Basic": lambda: f"Basic {_event()}",
    "Bearer 后为空": lambda: "Bearer ",
    "多个空格": lambda: f"Bearer   {_event()}",
    "非 ASCII": lambda: "Bearer é.é.é",
    "别的私钥": lambda: (
        f"Bearer {sign(_OTHER_KEY, 'admin', aud='blog-events', type='account.deleted')}"
    ),
    "受众 curryxu": lambda: f"Bearer {_event(aud='curryxu')}",
    "没有 type": lambda: f"Bearer {_event(type=...)}",
    "过期 31 秒": lambda: f"Bearer {_event(exp=int(time.time()) - 31)}",
    "访问令牌": lambda: f"Bearer {token()}",
}


@pytest.mark.parametrize("case", _REFUSED)
async def test_拒绝不合格的注销通知__不执行清理(postgres_url: str, case: str) -> None:
    app = build_app(postgres_url)
    cleaned: list[str] = []

    async def probe(_: AsyncSession, account_id: str) -> None:
        cleaned.append(account_id)

    app.state.account_cleanups.append(probe)

    async with _notices(postgres_url, app) as client:
        value = _REFUSED[case]()
        headers = {} if value is None else {b"Authorization": value.encode("latin-1")}
        response = await client.post(_URL, headers=headers)

    assert response.status_code == 401
    assert response.headers["content-type"].startswith("application/problem+json")
    assert response.json()["code"] == "unauthenticated"
    assert cleaned == []


async def test_拒绝不合格的注销通知__连续的未知密钥编号(postgres_url: str) -> None:
    app = build_app(postgres_url)
    fetches: list[httpx.Request] = []

    def publish(request: httpx.Request) -> httpx.Response:
        fetches.append(request)
        return httpx.Response(200, json=jwks(JWK))

    async with (
        _notices(postgres_url, app) as client,
        httpx.AsyncClient(transport=httpx.MockTransport(publish)) as keys,
    ):
        app.state.token_verifier.http = keys
        for kid in ("u1", "u2", "u3"):
            response = await client.post(_URL, headers=_bearer(_event(kid)))
            assert response.status_code == 401

    assert len(fetches) == 1


async def test_拒绝不合格的注销通知__公钥取不到(postgres_url: str) -> None:
    app = build_app(postgres_url)

    def fail(_: httpx.Request) -> httpx.Response:
        raise httpx.ConnectError("unreachable")

    async with (
        _notices(postgres_url, app) as client,
        httpx.AsyncClient(transport=httpx.MockTransport(fail)) as keys,
    ):
        app.state.token_verifier.http = keys
        response = await client.post(_URL, headers=_bearer(_event()))

    assert response.status_code == 503
    assert response.headers["content-type"].startswith("application/problem+json")
    assert response.json()["code"] == "auth_unavailable"


@pytest.mark.usefixtures("_drop_probe")
async def test_清理全部完成才确认送达__全部成功(
    postgres_url: str, db_session: AsyncSession
) -> None:
    app = build_app(postgres_url)

    async def first(session: AsyncSession, account_id: str) -> None:
        await _write(session, f"first {account_id}")

    async def second(session: AsyncSession, account_id: str) -> None:
        await _write(session, f"second {account_id}")

    app.state.account_cleanups.extend([first, second])

    async with _notices(postgres_url, app) as client:
        response = await client.post(_URL, headers=_bearer(_event()))

    assert response.status_code == 204
    rows = await db_session.execute(text("SELECT note FROM account_probe ORDER BY note"))
    assert list(rows.scalars()) == [f"first {_SUB}", f"second {_SUB}"]


@pytest.mark.usefixtures("_drop_probe")
async def test_清理全部完成才确认送达__一项失败(
    postgres_url: str, db_session: AsyncSession
) -> None:
    app = build_app(postgres_url)
    wrote: list[str] = []

    async def first(session: AsyncSession, account_id: str) -> None:
        await _write(session, account_id)
        wrote.append(account_id)

    async def second(_: AsyncSession, __: str) -> None:
        raise RuntimeError("cleanup failed")

    app.state.account_cleanups.extend([first, second])

    async with _notices(postgres_url, app) as client:
        response = await client.post(_URL, headers=_bearer(_event()))

    assert response.status_code == 500
    assert wrote == [_SUB]
    # the table itself was created in the undone transaction
    assert await db_session.scalar(text("SELECT to_regclass('account_probe')")) is None


def _assert_nothing_logged(caplog: pytest.LogCaptureFixture, notice: str) -> None:
    logged = caplog.text + "".join(str(vars(record)) for record in caplog.records)
    for secret in (_SUB, _JTI, notice, *notice.split(".")):
        assert secret not in logged
    assert [r.getMessage() for r in caplog.records if r.name.startswith("app.")] == []


async def _row_counts(session: AsyncSession) -> dict[str, int]:
    names = await session.execute(
        text("SELECT tablename FROM pg_tables WHERE schemaname = 'public'")
    )
    counts: dict[str, int] = {}
    for name in names.scalars().all():
        # names from the system catalog
        counts[name] = await session.scalar(text(f'SELECT count(*) FROM "{name}"')) or 0  # noqa: S608
    await session.rollback()
    return counts


async def test_处理通知不留账号信息__接受后数据库与日志(
    postgres_url: str, db_session: AsyncSession, caplog: pytest.LogCaptureFixture
) -> None:
    await make_post(db_session, "a", published_at=datetime(2026, 1, 1, tzinfo=UTC))
    before = await _row_counts(db_session)
    app = build_app(postgres_url, log_level="DEBUG")
    notice = _event()

    async with _notices(postgres_url, app) as client:
        response = await client.post(_URL, headers=_bearer(notice))

    assert response.status_code == 204
    _assert_nothing_logged(caplog, notice)
    # the marker that refuses the account's old tokens, and nothing else (post-reactions D37)
    assert await _row_counts(db_session) == {**before, "deleted_accounts": 1}


async def test_处理通知不留账号信息__拒绝后的日志(
    postgres_url: str, caplog: pytest.LogCaptureFixture
) -> None:
    app = build_app(postgres_url, log_level="DEBUG")
    notice = _event(exp=int(time.time()) - 31)

    async with _notices(postgres_url, app) as client:
        response = await client.post(_URL, headers=_bearer(notice))

    assert response.status_code == 401
    _assert_nothing_logged(caplog, notice)

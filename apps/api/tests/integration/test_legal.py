from __future__ import annotations

import asyncio
from collections.abc import Callable
from typing import Any

import pytest
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from tests.fakes import FakeClock
from tests.integration.helpers import Api

TERMS_ENDPOINT = "/api/v1/legal/terms"
PRIVACY_ENDPOINT = "/api/v1/legal/privacy"
VERSION_ENDPOINT = "/api/v1/legal/version"
AGREE_ENDPOINT = "/api/v1/legal/agree"

REGISTER_ENDPOINT = "/api/v1/auth/register"
SEND_CODE_ENDPOINT = "/api/v1/auth/email/send-code"
LOGIN_ENDPOINT = "/api/v1/auth/login"
REFRESH_ENDPOINT = "/api/v1/auth/refresh"
LOGOUT_ENDPOINT = "/api/v1/auth/logout"
ME_ENDPOINT = "/api/v1/users/me"


# ---------------------------------------------------------------------------
# Fixtures
# ---------------------------------------------------------------------------


@pytest.fixture
async def app(make_app: Callable[..., Any]) -> Any:
    """App with deterministic code factory (always returns '123456')."""
    from app.core.auth.deps import get_code_factory

    idx = [0]

    def factory() -> str:
        idx[0] += 1
        return "123456"

    _app = await make_app()
    _app.dependency_overrides[get_code_factory] = lambda: factory
    return _app


@pytest.fixture
def api(app: Any) -> Api:
    return Api(app)


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------


async def _register_alice(api: Api) -> None:
    r = await api.post(
        SEND_CODE_ENDPOINT, json={"email": "alice@example.com", "purpose": "register"}
    )
    assert r.status_code == 200, f"send-code failed: {r.status_code} {r.text}"
    r = await api.post(
        REGISTER_ENDPOINT,
        json={"email": "alice@example.com", "code": "123456", "password": "abc12345"},
    )
    assert r.status_code == 201, f"register failed: {r.status_code} {r.text}"


async def _login_alice(api: Api) -> str:
    r = await api.post(LOGIN_ENDPOINT, json={"email": "alice@example.com", "password": "abc12345"})
    assert r.status_code == 200, f"login failed: {r.status_code} {r.text}"
    return r.json()["accessToken"]  # type: ignore[no-any-return]


# ---------------------------------------------------------------------------
# 协议文档接口
# ---------------------------------------------------------------------------


async def test_协议文档接口__获取当前协议(api: Api) -> None:
    r = await api.get(TERMS_ENDPOINT)
    assert r.status_code == 200
    body = r.json()
    assert body["version"] == "2026-12-03"
    assert body["html"]  # non-empty

    r2 = await api.get(VERSION_ENDPOINT)
    assert r2.status_code == 200
    assert r2.json() == {"termsVersion": "2026-12-03", "privacyVersion": "2026-12-03"}


async def test_协议文档接口__公开文档可被共享缓存(api: Api) -> None:
    r = await api.get(TERMS_ENDPOINT)
    assert r.status_code == 200
    assert "public" in r.headers.get("cache-control", "")
    etag = r.headers.get("etag")
    assert etag is not None

    r2 = await api.get(TERMS_ENDPOINT, headers={"if-none-match": etag})
    assert r2.status_code == 304
    assert r2.content == b""


async def test_协议文档接口__没有生效文档(api: Api, db_session: AsyncSession) -> None:
    await db_session.execute(text("DELETE FROM legal_documents"))
    await db_session.commit()

    r = await api.get(TERMS_ENDPOINT)
    assert r.status_code == 404


async def test_协议文档接口__版本升级后只有新版本生效(
    app: Any, api: Api, db_session: AsyncSession
) -> None:
    from app.core.legal.service import publish_seed_documents

    await publish_seed_documents(app.state.session_factory, version="2026-12-10")

    r = await api.get(VERSION_ENDPOINT)
    assert r.status_code == 200
    assert r.json() == {"termsVersion": "2026-12-10", "privacyVersion": "2026-12-10"}

    # Old version rows must be inactive
    result = await db_session.execute(
        text("SELECT is_active FROM legal_documents WHERE version = '2026-12-03'")
    )
    old_rows = result.fetchall()
    assert all(not row[0] for row in old_rows), "Old version rows must have is_active=False"

    # Exactly one active row per type
    for doc_type in ("terms", "privacy"):
        result = await db_session.execute(
            text("SELECT COUNT(*) FROM legal_documents WHERE type = :type AND is_active IS TRUE"),
            {"type": doc_type},
        )
        assert result.scalar_one() == 1, f"Expected exactly one active row for {doc_type}"


# ---------------------------------------------------------------------------
# 协议同意接口
# ---------------------------------------------------------------------------


async def test_协议同意接口__同意当前版本(
    api: Api, app: Any, db_session: AsyncSession, clock: FakeClock
) -> None:
    await _register_alice(api)
    token = await _login_alice(api)

    r = await api.post(AGREE_ENDPOINT, json={"version": "2026-12-03"}, token=token)
    assert r.status_code == 200
    assert r.json() == {"success": True}

    result = await db_session.execute(
        text("SELECT terms_version, terms_agreed_at FROM users WHERE email = 'alice@example.com'")
    )
    row = result.fetchone()
    assert row is not None
    assert row[0] == "2026-12-03"
    agreed_at = row[1]
    diff = abs((agreed_at - clock.now()).total_seconds())
    assert diff <= 5, (
        f"terms_agreed_at={agreed_at!r} differs from clock.now()={clock.now()!r} by {diff}s"
    )


async def test_协议同意接口__版本不是当前版本(api: Api, db_session: AsyncSession) -> None:
    await _register_alice(api)
    token = await _login_alice(api)

    r = await api.post(AGREE_ENDPOINT, json={"version": "2026-12-02"}, token=token)
    assert r.status_code == 400
    assert r.json()["message"] == "Invalid or outdated version"

    result = await db_session.execute(
        text("SELECT terms_version FROM users WHERE email = 'alice@example.com'")
    )
    assert result.scalar_one() is None, "terms_version must remain NULL after rejected consent"


async def test_协议同意接口__未登录(api: Api, db_session: AsyncSession) -> None:
    r = await api.post(AGREE_ENDPOINT, json={"version": "2026-12-03"})
    assert r.status_code == 401

    result = await db_session.execute(
        text("SELECT COUNT(*) FROM users WHERE terms_version IS NOT NULL")
    )
    assert result.scalar_one() == 0, "No consent must be recorded without authentication"


# ---------------------------------------------------------------------------
# 接口来源限流
# ---------------------------------------------------------------------------


async def test_接口来源限流__其他接口不计入限额(app: Any, api: Api) -> None:
    """
    After exhausting the rate-limit window (10 login requests from one source),
    endpoints that do NOT carry enforce_source_rate_limit must NOT return 429.
    """
    SOURCE = "203.0.113.7"

    # Register alice so we have a valid access token for /users/me
    await _register_alice(api)
    alice_token = await _login_alice(api)

    # 10 logins with unregistered emails from fixed source → 10 × 401 (not rate-limited yet)
    for i in range(10):
        r = await api.post(
            LOGIN_ENDPOINT,
            json={"email": f"ghost{i}@example.com", "password": "abc12345"},
            source=SOURCE,
        )
        assert r.status_code == 401, f"Request {i + 1} expected 401, got {r.status_code}"

    # The following endpoints must NOT be rate-limited (they do not enforce source rate limit).
    # All use the same SOURCE so the limiter state is not reset by a different address.
    r = await api.post(REFRESH_ENDPOINT, json={"refreshToken": "whatever"}, source=SOURCE)
    assert r.status_code != 429, f"POST /auth/refresh unexpectedly got 429: {r.text}"

    r = await api.post(LOGOUT_ENDPOINT, source=SOURCE)
    assert r.status_code != 429, f"POST /auth/logout unexpectedly got 429: {r.text}"

    r = await api.get(ME_ENDPOINT, token=alice_token, source=SOURCE)
    assert r.status_code != 429, f"GET /users/me unexpectedly got 429: {r.text}"

    r = await api.get(TERMS_ENDPOINT, source=SOURCE)
    assert r.status_code != 429, f"GET /legal/terms unexpectedly got 429: {r.text}"

    # Positive control: a further login from the same source must now be 429,
    # proving the limiter is active and that SOURCE was not a no-op address.
    r = await api.post(
        LOGIN_ENDPOINT,
        json={"email": "ghost99@example.com", "password": "abc12345"},
        source=SOURCE,
    )
    assert r.status_code == 429, (
        f"Expected 429 from rate limiter after 10 logins, got {r.status_code}: {r.text}"
    )
    assert r.json()["message"] == "操作太频繁，请稍后再试"


# ---------------------------------------------------------------------------
# 版本接口缓存
# ---------------------------------------------------------------------------


async def test_legal__版本接口带ETag且支持304(app: Any, api: Api) -> None:
    from app.core.legal.service import publish_seed_documents

    # First response must carry Cache-Control and ETag
    r = await api.get(VERSION_ENDPOINT)
    assert r.status_code == 200
    assert "public" in r.headers.get("cache-control", "")
    etag = r.headers.get("etag")
    assert etag is not None, "GET /legal/version must respond with an ETag"

    # Conditional GET with the same ETag -> 304 with empty body
    r2 = await api.get(VERSION_ENDPOINT, headers={"if-none-match": etag})
    assert r2.status_code == 304
    assert r2.content == b""

    # If-None-Match: * -> 304
    r3 = await api.get(VERSION_ENDPOINT, headers={"if-none-match": "*"})
    assert r3.status_code == 304

    # After publishing a new version the old ETag no longer matches -> 200 with a different ETag
    await publish_seed_documents(app.state.session_factory, version="2026-12-10")
    r4 = await api.get(VERSION_ENDPOINT, headers={"if-none-match": etag})
    assert r4.status_code == 200, "New version must bust the ETag (expected 200, not 304)"
    new_etag = r4.headers.get("etag")
    assert new_etag != etag, "ETag must change after version upgrade"


# ---------------------------------------------------------------------------
# 协议文档表
# ---------------------------------------------------------------------------


async def test_协议文档表__并发发布只留一行生效(app: Any, db_session: AsyncSession) -> None:
    from app.core.legal.service import publish_seed_documents

    await db_session.execute(text("DELETE FROM legal_documents"))
    await db_session.commit()

    await asyncio.gather(
        publish_seed_documents(app.state.session_factory),
        publish_seed_documents(app.state.session_factory),
    )

    for doc_type in ("terms", "privacy"):
        result = await db_session.execute(
            text("SELECT COUNT(*) FROM legal_documents WHERE type = :type AND is_active IS TRUE"),
            {"type": doc_type},
        )
        assert result.scalar_one() == 1, (
            f"Expected exactly one active row for type={doc_type!r} after concurrent publish"
        )

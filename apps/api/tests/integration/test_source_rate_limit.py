from __future__ import annotations

import asyncio
from collections.abc import AsyncGenerator
from typing import TYPE_CHECKING

import pytest
from fastapi import APIRouter
from sqlalchemy import text

from app.core.auth.deps import enforce_source_rate_limit
from tests.integration.helpers import Api

if TYPE_CHECKING:
    from fastapi import FastAPI
    from sqlalchemy.ext.asyncio import AsyncSession


# ---------------------------------------------------------------------------
# Fixtures
# ---------------------------------------------------------------------------


@pytest.fixture
async def limited_app(make_app: object) -> AsyncGenerator[FastAPI]:
    """App with the probe router (test-only routes) included."""

    app: FastAPI = await make_app()  # type: ignore[operator]

    probe = APIRouter()

    @probe.get(
        "/probe/limited",
        dependencies=[pytest.importorskip("fastapi").Depends(enforce_source_rate_limit)],
    )
    async def _limited() -> dict[str, str]:
        return {"ok": "true"}

    @probe.get("/probe/open")
    async def _open() -> dict[str, str]:
        return {"ok": "true"}

    app.include_router(probe)
    yield app


@pytest.fixture
async def api(limited_app: object) -> Api:

    return Api(limited_app)  # type: ignore[arg-type]


# ---------------------------------------------------------------------------
# Rate-limit behaviour tests
# ---------------------------------------------------------------------------


async def test_接口来源限流__超出限额(api: Api, clock: object) -> None:
    from tests.fakes import FakeClock

    assert isinstance(clock, FakeClock)
    for _ in range(10):
        resp = await api.get("/probe/limited", source="203.0.113.7")
        assert resp.status_code == 200

    resp = await api.get("/probe/limited", source="203.0.113.7")
    assert resp.status_code == 429
    body = resp.json()
    assert body["message"] == "操作太频繁，请稍后再试"
    retry = body["retryAfterSeconds"]
    assert isinstance(retry, int)
    assert 1 <= retry <= 60
    assert retry == int(resp.headers["retry-after"])
    # FakeClock starts at 08:00:05; window starts at 08:00:00; 60 - 5 = 55
    assert retry == 55


async def test_接口来源限流__不同来源互不影响(api: Api) -> None:
    for _ in range(10):
        resp = await api.get("/probe/limited", source="203.0.113.7")
        assert resp.status_code == 200

    resp = await api.get("/probe/limited", source="203.0.113.8")
    assert resp.status_code == 200


async def test_接口来源限流__窗口过后恢复(api: Api, clock: object) -> None:
    from tests.fakes import FakeClock

    assert isinstance(clock, FakeClock)
    for _ in range(11):
        await api.get("/probe/limited", source="203.0.113.7")

    clock.advance(61)
    resp = await api.get("/probe/limited", source="203.0.113.7")
    assert resp.status_code == 200


async def test_接口来源限流__伪造的转发头不能绕过限额(api: Api) -> None:
    for i in range(10):
        resp = await api.get(
            "/probe/limited",
            source=f"198.51.100.{i}, 203.0.113.7",
        )
        assert resp.status_code == 200

    resp = await api.get(
        "/probe/limited",
        source="198.51.100.99, 203.0.113.7",
    )
    assert resp.status_code == 429


async def test_接口来源限流__多个应用实例合计计数(make_app: object, clock: object) -> None:
    from fastapi import Depends

    from tests.fakes import FakeClock

    assert isinstance(clock, FakeClock)

    # Both instances share the same auth_hash_secret so they compute the same source_key
    # for the same client address, allowing them to increment a shared DB counter.
    shared_secret = "shared-auth-hash-secret-32bytes!"
    app_a: FastAPI = await make_app(auth_hash_secret=shared_secret)  # type: ignore[operator]
    app_b: FastAPI = await make_app(auth_hash_secret=shared_secret)  # type: ignore[operator]

    probe = APIRouter()

    @probe.get("/probe/limited", dependencies=[Depends(enforce_source_rate_limit)])
    async def _limited() -> dict[str, str]:
        return {"ok": "true"}

    app_a.include_router(probe)
    app_b.include_router(probe)

    api_a = Api(app_a)
    api_b = Api(app_b)

    for _ in range(6):
        resp = await api_a.get("/probe/limited", source="203.0.113.7")
        assert resp.status_code == 200

    for _ in range(4):
        resp = await api_b.get("/probe/limited", source="203.0.113.7")
        assert resp.status_code == 200

    resp = await api_a.get("/probe/limited", source="203.0.113.7")
    assert resp.status_code == 429


async def test_接口来源限流__没有转发头时按连接地址计数(api: Api) -> None:
    for _ in range(10):
        resp = await api.get("/probe/limited", source="")
        assert resp.status_code == 200

    resp = await api.get("/probe/limited", source="")
    assert resp.status_code == 429
    assert resp.status_code != 500


# ---------------------------------------------------------------------------
# Data integrity tests
# ---------------------------------------------------------------------------


async def test_auth_rate_limits__不存来源地址原文(api: Api, db_session: AsyncSession) -> None:
    for _ in range(3):
        await api.get("/probe/limited", source="203.0.113.7")

    result = await db_session.execute(text("SELECT source_key, window_start FROM auth_rate_limits"))
    rows = result.fetchall()
    assert len(rows) > 0
    for row in rows:
        assert "203.0.113.7" not in str(row[0])
        assert "203.0.113.7" not in str(row[1])


async def test_auth_rate_limits__过期行被清理(
    api: Api, db_session: AsyncSession, clock: object
) -> None:
    from datetime import UTC, datetime

    from tests.fakes import FakeClock

    assert isinstance(clock, FakeClock)

    # Insert a row with a window_start older than 1 hour
    old_window = datetime(2026, 12, 14, 6, 0, 0, tzinfo=UTC)  # 2h before FakeClock start
    await db_session.execute(
        text("INSERT INTO auth_rate_limits (source_key, window_start, count) VALUES (:sk, :ws, 1)"),
        {"sk": "old-stale-key", "ws": old_window},
    )
    await db_session.commit()

    # Trigger a hit so purge runs
    await api.get("/probe/limited", source="203.0.113.7")

    result = await db_session.execute(
        text("SELECT source_key FROM auth_rate_limits WHERE source_key = 'old-stale-key'")
    )
    rows = result.fetchall()
    assert len(rows) == 0, "Stale row should have been purged"


async def test_auth_rate_limits__并发计数不丢(
    limited_app: object, db_session: AsyncSession, clock: object
) -> None:
    from fastapi import FastAPI

    from app.core.auth.ratelimit import SourceRateLimiter, source_key
    from tests.fakes import FakeClock

    assert isinstance(clock, FakeClock)
    assert isinstance(limited_app, FastAPI)

    app = limited_app
    limiter: SourceRateLimiter = SourceRateLimiter(
        session_factory=app.state.session_factory,
        clock=clock,
        key=app.state.auth_keys.code_hash,
    )

    address = "203.0.113.7"
    await asyncio.gather(*[limiter.hit(address) for _ in range(10)])

    sk = source_key(address, app.state.auth_keys.code_hash)
    from datetime import UTC, datetime

    now = clock.now()
    ts = int(now.timestamp())
    window_ts = (ts // 60) * 60
    window_start = datetime.fromtimestamp(window_ts, tz=UTC)

    result = await db_session.execute(
        text("SELECT count FROM auth_rate_limits WHERE source_key = :sk AND window_start = :ws"),
        {"sk": sk, "ws": window_start},
    )
    row = result.fetchone()
    assert row is not None
    assert row[0] == 10, f"Expected count 10, got {row[0]}"

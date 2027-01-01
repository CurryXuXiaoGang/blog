from __future__ import annotations

import asyncio
import socket
import types
from pathlib import Path

import pytest
from httpx import ASGITransport, AsyncClient
from sqlalchemy import make_url, text
from sqlalchemy.ext.asyncio import create_async_engine

from app.core.config import Settings
from app.core.db import health
from app.main import create_app

CERT_BUNDLE = Path(__file__).parents[2] / "certs" / "rds-ap-southeast-1-bundle.pem"


async def test_readyz__真实数据库返回200(client: AsyncClient) -> None:
    """With a healthy database, /readyz returns 200 {"status": "ok"} with no-store cache."""
    response = await client.get("/readyz")
    assert response.status_code == 200
    assert response.json() == {"status": "ok"}
    assert response.headers["cache-control"] == "no-store"


async def test_readyz__数据库拒绝连接时返回503() -> None:
    """When the database port actively refuses connections, /readyz returns 503 problem+json."""
    database_url = "postgresql+psycopg://user:pass@127.0.0.1:1/db"
    settings = Settings(app_env="local", database_url=database_url)
    app = create_app(settings=settings)
    async with (
        app.router.lifespan_context(app),
        AsyncClient(
            transport=ASGITransport(app=app),
            base_url="http://test",
        ) as ac,
    ):
        response = await ac.get("/readyz")

    assert response.status_code == 503
    assert "application/problem+json" in response.headers["content-type"]
    assert response.headers["cache-control"] == "no-store"
    body = response.json()
    assert body["type"] == "about:blank"
    assert "title" in body
    assert body["status"] == 503
    assert "detail" in body


async def test_readyz__数据库挂起时2秒内返回503(monkeypatch: pytest.MonkeyPatch) -> None:
    """With a listen-but-never-accept socket, /readyz gives up by its own limit, which is the 2
    seconds; what the test itself allows only ends a request that never would."""
    limits: list[float] = []

    def timeout(seconds: float) -> asyncio.Timeout:
        limits.append(seconds)
        return asyncio.timeout(seconds)

    monkeypatch.setattr(health, "asyncio", types.SimpleNamespace(timeout=timeout))
    sock = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
    sock.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
    sock.bind(("127.0.0.1", 0))
    sock.listen(1)
    port = sock.getsockname()[1]

    database_url = f"postgresql+psycopg://user:pass@127.0.0.1:{port}/db"
    settings = Settings(app_env="local", database_url=database_url)
    app = create_app(settings=settings)

    try:
        async with (
            app.router.lifespan_context(app),
            AsyncClient(
                transport=ASGITransport(app=app),
                base_url="http://test",
            ) as ac,
        ):
            async with asyncio.timeout(20):
                response = await ac.get("/readyz")
    finally:
        sock.close()

    assert response.status_code == 503, f"Expected 503, got {response.status_code}"
    assert limits == [2.0]


async def _readyz_status(settings: Settings) -> int:
    app = create_app(settings=settings)
    async with (
        app.router.lifespan_context(app),
        AsyncClient(
            transport=ASGITransport(app=app),
            base_url="http://test",
        ) as ac,
    ):
        response = await ac.get("/readyz")
    return response.status_code


async def test_后端只经校验证书的加密连接访问线上数据库__数据库不支持TLS时拒绝连接(
    postgres_url: str,
) -> None:
    """Split settings default to verify-full, so a server without TLS is refused."""
    url = make_url(postgres_url)

    settings = Settings(
        app_env="local",
        db_host=url.host,
        db_port=url.port,
        db_name=url.database,
        db_user=url.username,
        db_password=url.password,
        db_sslrootcert=str(CERT_BUNDLE),
    )

    assert await _readyz_status(settings) == 503
    # control: the same server and credentials are reachable without TLS, so TLS caused the 503
    without_tls = settings.model_copy(update={"db_sslmode": "disable"})
    assert await _readyz_status(without_tls) == 200


async def test_博客后端经站点域名访问__就绪检查经站点域名返回成功__空闲连接被数据库断开后仍返回200(
    postgres_url: str,
) -> None:
    """A pooled connection closed by the server must not fail the next readiness check."""
    app = create_app(settings=Settings(app_env="local", database_url=postgres_url))
    killer = create_async_engine(postgres_url)
    try:
        async with (
            app.router.lifespan_context(app),
            AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as ac,
        ):
            assert (await ac.get("/readyz")).status_code == 200
            # the one connection that request left in the pool
            async with app.state.session_factory() as session:
                pid = await session.scalar(text("SELECT pg_backend_pid()"))
            async with killer.connect() as conn:
                # the second argument waits until the backend process is really gone
                assert await conn.scalar(
                    text("SELECT pg_terminate_backend(:pid, 5000)"), {"pid": pid}
                )

            response = await ac.get("/readyz")
    finally:
        await killer.dispose()

    assert response.status_code == 200

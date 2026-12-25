from __future__ import annotations

import socket
import time

from httpx import ASGITransport, AsyncClient

from app.core.config import Settings
from app.main import create_app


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


async def test_readyz__数据库挂起时2秒内返回503() -> None:
    """With a listen-but-never-accept socket, /readyz returns 503 in under 3 seconds."""
    sock = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
    sock.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
    sock.bind(("127.0.0.1", 0))
    sock.listen(1)
    port = sock.getsockname()[1]

    database_url = f"postgresql+psycopg://user:pass@127.0.0.1:{port}/db"
    settings = Settings(app_env="local", database_url=database_url)
    app = create_app(settings=settings)

    start = time.monotonic()
    try:
        async with (
            app.router.lifespan_context(app),
            AsyncClient(
                transport=ASGITransport(app=app),
                base_url="http://test",
            ) as ac,
        ):
            response = await ac.get("/readyz")
    finally:
        sock.close()

    elapsed = time.monotonic() - start
    assert response.status_code == 503, f"Expected 503, got {response.status_code}"
    assert elapsed < 3.0, f"Response took {elapsed:.2f}s; must be under 3s"

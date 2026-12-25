from __future__ import annotations

import pytest
from fastapi import Depends
from fastapi.responses import JSONResponse
from httpx import ASGITransport, AsyncClient
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import Settings
from app.core.db.session import get_session
from app.main import create_app

pytestmark = pytest.mark.usefixtures("probe_table")


async def test_会话依赖__不自动提交(postgres_url: str, db_session: AsyncSession) -> None:
    """Verify get_session does not auto-commit: data inserted via the dependency
    must be invisible from a separate connection after the route handler returns."""
    settings = Settings(app_env="local", database_url=postgres_url)
    app = create_app(settings=settings)

    @app.get("/test-no-commit")
    async def insert_without_commit(
        session: AsyncSession = Depends(get_session),  # noqa: B008  # FastAPI dependency injection requires Depends() in defaults
    ) -> JSONResponse:
        await session.execute(text("INSERT INTO fixture_probe (note) VALUES ('uncommitted')"))
        return JSONResponse(content={"ok": True})

    async with (
        app.router.lifespan_context(app),
        AsyncClient(
            transport=ASGITransport(app=app),
            base_url="http://test",
        ) as ac,
    ):
        resp = await ac.get("/test-no-commit")

    assert resp.status_code == 200

    # db_session is a separate connection; the uncommitted insert must not be visible.
    result = await db_session.execute(text("SELECT COUNT(*) FROM fixture_probe"))
    count = result.scalar_one()
    assert count == 0, f"Expected 0 rows (get_session rolled back), got {count}"

from __future__ import annotations

import asyncio

from sqlalchemy import text
from sqlalchemy.ext.asyncio import create_async_engine

# Migration tests are synchronous because env.py uses asyncio.run internally;
# calling asyncio.run from an already-running event loop would raise RuntimeError.


def test_migrations__升级到head后alembic_version有记录(postgres_url: str) -> None:
    """After alembic upgrade head, alembic_version table contains the current head revision."""
    from alembic.config import Config
    from alembic.script import ScriptDirectory

    cfg = Config("alembic.ini")
    expected_head = ScriptDirectory.from_config(cfg).get_current_head()

    async def _check() -> list[str]:
        engine = create_async_engine(postgres_url)
        async with engine.connect() as conn:
            result = await conn.execute(text("SELECT version_num FROM alembic_version"))
            rows = [str(row[0]) for row in result.fetchall()]
        await engine.dispose()
        return rows

    rows = asyncio.run(_check())
    assert len(rows) == 1, f"Expected 1 alembic_version row, got {rows}"
    assert rows[0] == expected_head, f"Expected revision {expected_head}, got {rows[0]}"


def test_migrations__alembic_check无差异(postgres_url: str) -> None:
    """Running alembic check on a freshly upgraded DB finds no pending differences."""
    from alembic.config import Config

    from alembic import command

    # Use a separate migration_check database so the probe_table (fixture only, not in
    # migrations) does not cause a spurious "table not in model" diff.
    parts = postgres_url.rsplit("/", 1)
    migration_check_url = parts[0] + "/migration_check"
    admin_url = parts[0] + "/postgres"

    async def _create_db() -> None:
        engine = create_async_engine(admin_url, isolation_level="AUTOCOMMIT")
        async with engine.connect() as conn:
            await conn.execute(text("DROP DATABASE IF EXISTS migration_check"))
            await conn.execute(text("CREATE DATABASE migration_check"))
        await engine.dispose()

    async def _drop_db() -> None:
        engine = create_async_engine(admin_url, isolation_level="AUTOCOMMIT")
        async with engine.connect() as conn:
            await conn.execute(text("DROP DATABASE IF EXISTS migration_check"))
        await engine.dispose()

    asyncio.run(_create_db())
    try:
        cfg = Config("alembic.ini")
        cfg.set_main_option("sqlalchemy.url", migration_check_url)
        command.upgrade(cfg, "head")
        command.check(cfg)  # raises SystemExit(1) if differences are detected
    finally:
        asyncio.run(_drop_db())

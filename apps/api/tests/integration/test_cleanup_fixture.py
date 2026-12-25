from __future__ import annotations

import pytest
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

pytestmark = pytest.mark.usefixtures("probe_table")


async def test_清表夹具__写入一行(db_session: AsyncSession) -> None:
    """Insert a row into fixture_probe; it must be visible within the same transaction."""
    await db_session.execute(text("INSERT INTO fixture_probe (note) VALUES ('test-row')"))
    await db_session.commit()
    result = await db_session.execute(text("SELECT COUNT(*) FROM fixture_probe"))
    count = result.scalar_one()
    assert count == 1


async def test_清表夹具__下一个测试看不到上一个测试的行(db_session: AsyncSession) -> None:
    """After the cleanup fixture truncated fixture_probe, this test must see 0 rows."""
    result = await db_session.execute(text("SELECT COUNT(*) FROM fixture_probe"))
    count = result.scalar_one()
    assert count == 0

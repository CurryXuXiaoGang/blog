from __future__ import annotations

import asyncio
import logging

from sqlalchemy import text
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

logger = logging.getLogger(__name__)


async def check_database(
    session_factory: async_sessionmaker[AsyncSession],
    timeout_seconds: float = 2.0,
) -> bool:
    """Execute SELECT 1 within timeout_seconds.

    Logs the exception TYPE NAME only — never the connection string — to avoid
    leaking credentials through log output.
    """
    try:
        async with asyncio.timeout(timeout_seconds):
            async with session_factory() as session:
                await session.execute(text("SELECT 1"))
        return True
    except (SQLAlchemyError, OSError, TimeoutError) as exc:
        logger.warning("Database check failed: %s", type(exc).__name__)
        return False

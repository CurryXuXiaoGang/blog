from __future__ import annotations

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession


async def lock_quota(session: AsyncSession, name: str) -> None:
    """Holds the named quota until the transaction ends, so that "count, then add" cannot be
    overtaken by another request."""
    await session.execute(select(func.pg_advisory_xact_lock(func.hashtext(f"quota:{name}"))))

from __future__ import annotations

from datetime import datetime

from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession


class RateLimitRepository:
    """Data access for the ``auth_rate_limits`` table.

    All SQL uses bind parameters — no string interpolation.
    """

    @staticmethod
    async def increment(
        session: AsyncSession,
        source_key: str,
        window_start: datetime,
        now: datetime,
    ) -> int:
        """Atomically increment the counter for *source_key* in *window_start*.

        Inserts a new row (count=1) or updates an existing one (count+=1) using
        a single ``INSERT … ON CONFLICT DO UPDATE … RETURNING count`` so the
        increment is safe under concurrent callers.
        """
        result = await session.execute(
            text(
                "INSERT INTO auth_rate_limits (source_key, window_start, count) "
                "VALUES (:source_key, :window_start, 1) "
                "ON CONFLICT (source_key, window_start) DO UPDATE "
                "SET count = auth_rate_limits.count + 1, updated_at = :now "
                "RETURNING count"
            ),
            {"source_key": source_key, "window_start": window_start, "now": now},
        )
        row = result.fetchone()
        assert row is not None  # RETURNING always returns exactly one row here
        return int(row[0])

    @staticmethod
    async def purge_before(session: AsyncSession, cutoff: datetime) -> None:
        """Delete all rows whose *window_start* is earlier than *cutoff*."""
        await session.execute(
            text("DELETE FROM auth_rate_limits WHERE window_start < :cutoff"),
            {"cutoff": cutoff},
        )

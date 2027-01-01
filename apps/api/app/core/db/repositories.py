from __future__ import annotations

from sqlalchemy import Connection, func, select
from sqlalchemy.exc import DBAPIError
from sqlalchemy.ext.asyncio import AsyncSession


def set_local_timeouts(connection: Connection, *, lock_ms: int, statement_ms: int) -> None:
    """For the current transaction only, as SET LOCAL: the connection goes back to the pool
    with the values it had."""
    connection.execute(
        select(
            func.set_config("lock_timeout", f"{lock_ms}ms", True),
            func.set_config("statement_timeout", f"{statement_ms}ms", True),
        )
    )


async def limit_lock_waits(session: AsyncSession, seconds: float) -> None:
    """Each lock that somebody else holds is waited for this long, in this transaction only."""
    await session.execute(select(func.set_config("lock_timeout", f"{int(seconds * 1000)}ms", True)))


def waited_too_long(error: DBAPIError) -> bool:
    """Whether `limit_lock_waits` ended the statement; its transaction is good for nothing else."""
    return getattr(error.orig, "sqlstate", None) == "55P03"  # lock_not_available

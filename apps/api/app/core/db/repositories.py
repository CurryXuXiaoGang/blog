from __future__ import annotations

from sqlalchemy import Connection, func, select


def set_local_timeouts(connection: Connection, *, lock_ms: int, statement_ms: int) -> None:
    """For the current transaction only, as SET LOCAL: the connection goes back to the pool
    with the values it had."""
    connection.execute(
        select(
            func.set_config("lock_timeout", f"{lock_ms}ms", True),
            func.set_config("statement_timeout", f"{statement_ms}ms", True),
        )
    )

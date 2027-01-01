from __future__ import annotations

from collections.abc import AsyncGenerator

from fastapi import Request
from sqlalchemy import Connection, ExceptionContext, event
from sqlalchemy.ext.asyncio import (
    AsyncEngine,
    AsyncSession,
    async_sessionmaker,
    create_async_engine,
)
from sqlalchemy.orm import Session, SessionTransaction

from app.core.config import Settings
from app.core.db.repositories import set_local_timeouts

# for inbox processing only; each far longer than the largest package takes
INBOX_LOCK_TIMEOUT_SECONDS = 600
INBOX_STATEMENT_TIMEOUT_SECONDS = 660


def _drop_error_detail(context: ExceptionContext) -> None:
    error = context.original_exception
    primary = getattr(getattr(error, "diag", None), "message_primary", None)
    if primary is None:  # not an answer of the server, such as a failed connection
        return
    full = str(error)
    error.args = (primary,)
    wrapped = context.sqlalchemy_exception
    if wrapped is not None:
        wrapped.args = (str(wrapped.args[0]).replace(full, primary), *wrapped.args[1:])


def strip_error_detail(engine: AsyncEngine) -> None:
    """Leave only the main message in the errors PostgreSQL answers with.

    Their DETAIL quotes the refused key or the whole row, account ids included, and would go
    wherever the error is written. `diag` still has every field.
    """
    event.listen(engine.sync_engine, "handle_error", _drop_error_detail)


def create_session_factory(settings: Settings) -> async_sessionmaker[AsyncSession]:
    # engine is lazy; connections are established on first use, not at factory creation
    # hide_parameters keeps bound values out of DBAPIError messages
    # pool_pre_ping replaces pooled connections the server has closed (restart, failover, idle
    # kill) instead of failing the first request that picks one up
    engine = create_async_engine(
        settings.sqlalchemy_url(), echo=False, hide_parameters=True, pool_pre_ping=True
    )
    strip_error_detail(engine)
    return async_sessionmaker(bind=engine, expire_on_commit=False, class_=AsyncSession)


async def dispose_session_factory(factory: async_sessionmaker[AsyncSession]) -> None:
    engine: AsyncEngine = factory.kw["bind"]
    await engine.dispose()


def create_inbox_session_factory(
    factory: async_sessionmaker[AsyncSession],
    *,
    lock_timeout: float = INBOX_LOCK_TIMEOUT_SECONDS,
    statement_timeout: float = INBOX_STATEMENT_TIMEOUT_SECONDS,
) -> async_sessionmaker[AsyncSession]:
    """Sessions on the same pool whose every transaction bounds its waits (seconds).

    The sessions of `factory` itself are not affected.
    """

    class BoundedSession(Session):
        pass

    def bound(_: Session, __: SessionTransaction, connection: Connection) -> None:
        set_local_timeouts(
            connection,
            lock_ms=int(lock_timeout * 1000),
            statement_ms=int(statement_timeout * 1000),
        )

    event.listen(BoundedSession, "after_begin", bound)
    return async_sessionmaker(
        **factory.kw, class_=factory.class_, sync_session_class=BoundedSession
    )


async def get_session(request: Request) -> AsyncGenerator[AsyncSession]:
    # Does not auto-commit; caller (service layer) is responsible for committing.
    # Rolls back any uncommitted transaction on exit to avoid leaking partial writes.
    factory: async_sessionmaker[AsyncSession] = request.app.state.session_factory
    session = factory()
    request.state.db_session = session  # for app.core.places
    try:
        yield session
    finally:
        await session.rollback()
        await session.close()

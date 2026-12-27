from __future__ import annotations

from collections.abc import AsyncGenerator

from fastapi import Request
from sqlalchemy.ext.asyncio import (
    AsyncEngine,
    AsyncSession,
    async_sessionmaker,
    create_async_engine,
)

from app.core.config import Settings


def create_session_factory(settings: Settings) -> async_sessionmaker[AsyncSession]:
    # engine is lazy; connections are established on first use, not at factory creation
    # hide_parameters keeps bound values out of DBAPIError messages
    # pool_pre_ping replaces pooled connections the server has closed (restart, failover, idle
    # kill) instead of failing the first request that picks one up
    engine = create_async_engine(
        settings.sqlalchemy_url(), echo=False, hide_parameters=True, pool_pre_ping=True
    )
    return async_sessionmaker(bind=engine, expire_on_commit=False, class_=AsyncSession)


async def dispose_session_factory(factory: async_sessionmaker[AsyncSession]) -> None:
    engine: AsyncEngine = factory.kw["bind"]
    await engine.dispose()


async def get_session(request: Request) -> AsyncGenerator[AsyncSession]:
    # Does not auto-commit; caller (service layer) is responsible for committing.
    # Rolls back any uncommitted transaction on exit to avoid leaking partial writes.
    factory: async_sessionmaker[AsyncSession] = request.app.state.session_factory
    session = factory()
    try:
        yield session
    finally:
        await session.rollback()
        await session.close()

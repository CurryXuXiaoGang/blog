from __future__ import annotations

import asyncio
from collections.abc import AsyncGenerator, Callable, Generator
from contextlib import AsyncExitStack
from typing import Any

import pytest
from httpx import ASGITransport, AsyncClient
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession, create_async_engine

from app.core.config import Settings
from app.core.db.session import create_session_factory, dispose_session_factory
from app.main import create_app
from tests.fakes import FakeClock, FakeEmailSender
from tests.integration.helpers import Api
from tests.integration.postgres import start_postgres


@pytest.fixture(scope="session")
def postgres_url() -> Generator[str]:
    """Session-scoped real PostgreSQL container with alembic upgrade head applied."""
    from alembic.config import Config

    from alembic import command

    container, url = start_postgres()
    cfg = Config("alembic.ini")
    cfg.set_main_option("sqlalchemy.url", url)
    command.upgrade(cfg, "head")
    yield url
    container.stop()


@pytest.fixture(scope="session")
def _db_engine(postgres_url: str) -> AsyncEngine:
    """Session-scoped async engine used only to access the dialect for identifier quoting."""
    return create_async_engine(postgres_url)


@pytest.fixture(scope="session")
def probe_table(postgres_url: str) -> Generator[None]:
    """Session-scoped fixture_probe table for cleanup and session dependency tests.

    Not in Alembic migrations; created and dropped around the entire test session.
    """

    async def _create() -> None:
        engine = create_async_engine(postgres_url)
        async with engine.connect() as conn:
            await conn.execute(
                text(
                    "CREATE TABLE IF NOT EXISTS fixture_probe "
                    "(id serial primary key, note text not null)"
                )
            )
            await conn.commit()
        await engine.dispose()

    async def _drop() -> None:
        engine = create_async_engine(postgres_url)
        async with engine.connect() as conn:
            await conn.execute(text("DROP TABLE IF EXISTS fixture_probe"))
            await conn.commit()
        await engine.dispose()

    asyncio.run(_create())
    yield
    asyncio.run(_drop())


@pytest.fixture
async def db_session(postgres_url: str) -> AsyncGenerator[AsyncSession]:
    """Function-scoped async session for direct database access in integration tests."""
    settings = Settings(app_env="local", database_url=postgres_url)
    factory = create_session_factory(settings)
    session = factory()
    try:
        yield session
    finally:
        # Inner finally guarantees engine disposal even if rollback or close raises.
        try:
            await session.rollback()
            await session.close()
        finally:
            await dispose_session_factory(factory)


@pytest.fixture
async def client(postgres_url: str) -> AsyncGenerator[AsyncClient]:
    """Function-scoped httpx AsyncClient backed by the real app lifespan and database."""
    settings = Settings(app_env="local", database_url=postgres_url)
    app = create_app(settings=settings)
    async with (
        app.router.lifespan_context(app),
        AsyncClient(
            transport=ASGITransport(app=app),
            base_url="http://test",
        ) as ac,
    ):
        yield ac


@pytest.fixture
def clock() -> FakeClock:
    """Function-scoped fake clock seeded at 2026-12-14 08:00:05 UTC."""
    return FakeClock()


@pytest.fixture
def email_sender() -> FakeEmailSender:
    """Function-scoped fake email sender for integration tests."""
    return FakeEmailSender()


@pytest.fixture
async def make_app(
    postgres_url: str, clock: FakeClock, email_sender: FakeEmailSender
) -> AsyncGenerator[Callable[..., Any]]:
    """Async factory fixture.

    Usage::

        app = await make_app()           # default settings
        app = await make_app(trusted_proxy_hops=2)  # override

    Every created app's lifespan is entered immediately and exited on fixture teardown.
    """
    from app.core.auth.deps import get_clock, get_email_sender

    stack = AsyncExitStack()

    async def _factory(**overrides: Any) -> Any:
        settings = Settings(app_env="local", database_url=postgres_url, **overrides)
        app = create_app(settings=settings)
        app.dependency_overrides[get_clock] = lambda: clock
        app.dependency_overrides[get_email_sender] = lambda: email_sender
        await stack.enter_async_context(app.router.lifespan_context(app))
        # Wait for seed documents to be published so every test starts with live documents.
        await app.state.legal_seed_task
        return app

    yield _factory

    await stack.aclose()


@pytest.fixture
async def app(make_app: Callable[..., Any]) -> Any:
    """Single app instance built with default settings."""
    return await make_app()


@pytest.fixture
def api(app: Any) -> Api:
    """Api helper wrapping the default app."""
    return Api(app)


@pytest.fixture(autouse=True)
async def _cleanup_tables(
    db_session: AsyncSession, _db_engine: AsyncEngine
) -> AsyncGenerator[None]:
    """Truncate all public tables (except alembic_version) after every integration test."""
    yield
    result = await db_session.execute(
        text(
            "SELECT tablename FROM pg_tables "
            "WHERE schemaname = 'public' AND tablename != 'alembic_version'"
        )
    )
    tables = list(result.scalars().all())
    if tables:
        preparer = _db_engine.dialect.identifier_preparer
        quoted = ", ".join(preparer.quote(str(t)) for t in tables)
        await db_session.execute(text(f"TRUNCATE {quoted} RESTART IDENTITY CASCADE"))  # noqa: S608  # table names from pg_tables system catalog, quoted via dialect.identifier_preparer
        await db_session.commit()

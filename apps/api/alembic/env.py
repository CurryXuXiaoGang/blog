from __future__ import annotations

import asyncio
import logging
import sys
from logging.config import fileConfig
from typing import Any

from sqlalchemy import Connection
from sqlalchemy.ext.asyncio import async_engine_from_config

# Import all models so Base.metadata is complete before autogenerate inspects it.
import app.models  # noqa: F401
from alembic import context
from app.core.config import get_settings
from app.core.db.base import Base
from app.core.db.session import strip_error_detail
from app.core.log_redaction import install_log_redaction, redacted_excepthook

config = context.config

if config.config_file_name is not None:
    fileConfig(config.config_file_name, disable_existing_loggers=False)

# In production this runs as a task that writes to the log group of the service, and a failed
# migration ends in a traceback Python prints itself: both get the redaction of the service's log.
install_log_redaction(logging.getLogger().handlers)
sys.excepthook = redacted_excepthook

target_metadata = Base.metadata


def get_url() -> str:
    # Explicit sqlalchemy.url in alembic.ini (or via cfg.set_main_option) takes priority;
    # used in tests and CLI usage. Falls back to Settings for production commands.
    url = config.get_main_option("sqlalchemy.url")
    if url:
        return url
    return get_settings().sqlalchemy_url()


def run_migrations_offline() -> None:
    context.configure(
        url=get_url(),
        target_metadata=target_metadata,
        literal_binds=True,
        dialect_opts={"paramstyle": "named"},
        compare_type=True,
    )
    with context.begin_transaction():
        context.run_migrations()


def do_run_migrations(connection: Connection) -> None:
    context.configure(
        connection=connection,
        target_metadata=target_metadata,
        compare_type=True,
    )
    with context.begin_transaction():
        context.run_migrations()


async def run_async_migrations() -> None:
    configuration: dict[str, Any] = dict(config.get_section(config.config_ini_section) or {})
    configuration["sqlalchemy.url"] = get_url()
    connectable = async_engine_from_config(
        configuration, prefix="sqlalchemy.", hide_parameters=True
    )
    strip_error_detail(connectable)
    async with connectable.connect() as connection:
        await connection.run_sync(do_run_migrations)
    await connectable.dispose()


def run_migrations_online() -> None:
    asyncio.run(run_async_migrations())


if context.is_offline_mode():
    run_migrations_offline()
else:
    run_migrations_online()

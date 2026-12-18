from __future__ import annotations

import asyncio
from asyncio import Task
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager, suppress
from typing import Any

from fastapi import FastAPI

from app import probes
from app.core.auth.keys import resolve_auth_keys
from app.core.config import Settings, get_settings
from app.core.db.session import create_session_factory, dispose_session_factory
from app.core.email.factory import build_email_sender
from app.core.legal.service import publish_seed_documents_safely
from app.core.logging import setup_logging
from app.core.openapi import install_custom_openapi, operation_id
from app.core.problem import install_error_handlers
from app.router import api_v1


def create_app(settings: Settings | None = None) -> FastAPI:
    if settings is None:
        settings = get_settings()

    setup_logging(settings)

    # Capture settings in a closure so the lifespan has access without module-level state.
    _settings = settings

    @asynccontextmanager
    async def lifespan(app: FastAPI) -> AsyncIterator[None]:
        factory = create_session_factory(_settings)
        app.state.session_factory = factory
        app.state.auth_keys = resolve_auth_keys(_settings)
        app.state.email_sender = build_email_sender(_settings)
        # Publish seed documents in the background so the app can start even when the
        # database is unreachable.  The existing test_readyz tests require the lifespan
        # to complete in under 3 seconds with a hanging database.
        seed_task: Task[Any] = asyncio.create_task(publish_seed_documents_safely(factory))
        app.state.legal_seed_task = seed_task
        try:
            yield
        finally:
            seed_task.cancel()
            with suppress(asyncio.CancelledError):
                await seed_task
            await dispose_session_factory(factory)

    app = FastAPI(lifespan=lifespan, generate_unique_id_function=operation_id)
    app.state.settings = _settings
    app.include_router(probes.router)
    app.include_router(api_v1)
    install_error_handlers(app)
    install_custom_openapi(app)

    return app

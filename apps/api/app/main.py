from __future__ import annotations

from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from fastapi import FastAPI

from app import probes
from app.core.auth.keys import resolve_auth_keys
from app.core.config import Settings, get_settings
from app.core.db.session import create_session_factory, dispose_session_factory
from app.core.email.factory import build_email_sender
from app.core.logging import setup_logging
from app.core.openapi import operation_id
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
        try:
            yield
        finally:
            await dispose_session_factory(factory)

    app = FastAPI(lifespan=lifespan, generate_unique_id_function=operation_id)
    app.state.settings = _settings
    app.include_router(probes.router)
    app.include_router(api_v1)
    install_error_handlers(app)

    return app

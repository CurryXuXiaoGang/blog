from __future__ import annotations

from fastapi import FastAPI

from app import probes
from app.core.config import Settings, get_settings
from app.core.logging import setup_logging
from app.router import api_v1


def create_app(settings: Settings | None = None) -> FastAPI:
    """Application factory used by uvicorn with --factory flag."""
    if settings is None:
        settings = get_settings()

    setup_logging(settings)

    app = FastAPI()
    app.include_router(probes.router)
    app.include_router(api_v1)

    return app

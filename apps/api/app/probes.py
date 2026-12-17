from __future__ import annotations

from fastapi import APIRouter, Request
from fastapi.responses import JSONResponse

from app.core.db.health import check_database

router = APIRouter()

_CACHE_NO_STORE = {"Cache-Control": "no-store"}


@router.get("/healthz")
async def healthz() -> JSONResponse:
    return JSONResponse(content={"status": "ok"}, headers=_CACHE_NO_STORE)


@router.get("/readyz")
async def readyz(request: Request) -> JSONResponse:
    # Delegates entirely to check_database; no direct DB access in the router (arch.md §3).
    ok = await check_database(request.app.state.session_factory)
    if ok:
        return JSONResponse(content={"status": "ok"}, headers=_CACHE_NO_STORE)
    return JSONResponse(
        status_code=503,
        content={
            "type": "about:blank",
            "title": "Service Unavailable",
            "status": 503,
            "detail": "Database connection failed",
        },
        headers={**_CACHE_NO_STORE, "Content-Type": "application/problem+json"},
        media_type="application/problem+json",
    )

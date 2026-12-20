from __future__ import annotations

from fastapi import APIRouter

from app.core.auth.routers import auth_router, users_router
from app.core.legal.routers import legal_router

# downstream changes attach their routers here via include_router
api_v1 = APIRouter(prefix="/api/v1")
api_v1.include_router(auth_router)
api_v1.include_router(users_router)
api_v1.include_router(legal_router)

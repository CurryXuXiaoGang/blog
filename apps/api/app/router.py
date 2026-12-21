from __future__ import annotations

from fastapi import APIRouter

# downstream changes attach their routers here via include_router
api_v1 = APIRouter(prefix="/api/v1")

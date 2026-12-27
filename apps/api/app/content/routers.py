from __future__ import annotations

from typing import Annotated

from fastapi import APIRouter, Depends, Query, Request, Response
from sqlalchemy.ext.asyncio import AsyncSession

from app.content import services
from app.content.caching import cached_json
from app.content.schemas import PostPage
from app.core.config import Settings
from app.core.db.session import get_session
from app.core.problem import problem_responses

router = APIRouter(prefix="/posts")


@router.get("", response_model=PostPage, responses=problem_responses(400))
async def list_posts(
    request: Request,
    session: Annotated[AsyncSession, Depends(get_session)],
    page: Annotated[int, Query(ge=1)] = 1,
    page_size: Annotated[int, Query(ge=1, le=50)] = 10,
) -> Response:
    settings: Settings = request.app.state.settings
    payload = await services.list_posts(
        session, page=page, page_size=page_size, public_site_url=settings.public_site_url
    )
    # Cross-origin reads are allowed on this route only, hence no CORS middleware.
    headers = {"Vary": "Origin"}
    if request.headers.get("origin") == settings.cors_allow_origin:
        headers["Access-Control-Allow-Origin"] = settings.cors_allow_origin
    return cached_json(request, payload, headers)

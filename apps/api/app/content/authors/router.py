from __future__ import annotations

from typing import Annotated

from fastapi import APIRouter, Depends, Request, Response
from sqlalchemy.ext.asyncio import AsyncSession

from app.content.authors import service
from app.content.authors.schemas import AuthorList, PublicAuthorDetail
from app.content.caching import cached_json
from app.core.db.session import get_session
from app.core.errors import NotFoundError
from app.core.problem import problem_responses


def _require_profiles(request: Request) -> None:
    if not request.app.state.settings.author_profiles_enabled:
        raise NotFoundError("Not Found", headers={"Cache-Control": "no-store"})


router = APIRouter(prefix="/authors", dependencies=[Depends(_require_profiles)])


@router.get("", response_model=AuthorList, responses=problem_responses(404))
async def list_authors(
    request: Request, session: Annotated[AsyncSession, Depends(get_session)]
) -> Response:
    return cached_json(request, await service.list_authors(session), {})


@router.get("/{handle}", response_model=PublicAuthorDetail, responses=problem_responses(404))
async def get_author(
    request: Request, session: Annotated[AsyncSession, Depends(get_session)], handle: str
) -> Response:
    settings = request.app.state.settings
    author = await service.get_author(
        session, handle, follows_enabled=settings.follows_on, with_views=settings.view_count_enabled
    )
    return cached_json(request, author, {})

from __future__ import annotations

from typing import Annotated

from fastapi import APIRouter, Depends, Query, Request, Response
from sqlalchemy.ext.asyncio import AsyncSession

from app.content.caching import cached_json
from app.content.search import service
from app.content.search.schemas import RelatedPosts, SearchPage
from app.core.db.session import get_session
from app.core.errors import TooManyRequestsError
from app.core.problem import problem_responses

router = APIRouter()


@router.get("/search", response_model=SearchPage, responses=problem_responses(400, 429))
async def search_posts(
    request: Request,
    session: Annotated[AsyncSession, Depends(get_session)],
    q: str = "",
    page: Annotated[int, Query(ge=1)] = 1,
    page_size: Annotated[int, Query(ge=1, le=50)] = 10,
) -> Response:
    state = request.app.state
    query = service.clean_query(q)
    # only what will be searched is counted
    if seconds := state.search_rate.take(state.clock()):
        raise TooManyRequestsError("Too many searches", seconds, extra={"code": "search_busy"})
    found = await service.search_posts(
        session,
        state.search_index,
        query,
        page=page,
        page_size=page_size,
        with_authors=state.settings.author_profiles_enabled,
    )
    return cached_json(request, found, {})


@router.get("/posts/{slug}/related", response_model=RelatedPosts, responses=problem_responses(404))
async def related_posts(
    request: Request, session: Annotated[AsyncSession, Depends(get_session)], slug: str
) -> Response:
    state = request.app.state
    found = await service.related_posts(
        session, state.search_index, slug, with_authors=state.settings.author_profiles_enabled
    )
    return cached_json(request, found, {})

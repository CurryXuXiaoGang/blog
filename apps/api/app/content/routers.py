from __future__ import annotations

from typing import Annotated

from fastapi import APIRouter, Depends, Query, Request, Response
from fastapi.exceptions import RequestValidationError
from sqlalchemy.ext.asyncio import AsyncSession

from app.content import services
from app.content.caching import cached_json
from app.content.models import Language
from app.content.schemas import MonthList, PostDetail, PostPage, SortKey, TagList
from app.core.config import Settings
from app.core.db.session import get_session
from app.core.problem import problem_responses

router = APIRouter(prefix="/posts")
browse_router = APIRouter()


@router.get("", response_model=PostPage, responses=problem_responses(400, 404))
async def list_posts(
    request: Request,
    session: Annotated[AsyncSession, Depends(get_session)],
    page: Annotated[int, Query(ge=1)] = 1,
    page_size: Annotated[int, Query(ge=1, le=50)] = 10,
    tag: str | None = None,
    month: Annotated[str | None, Query(pattern=r"^[0-9]{4}-(0[1-9]|1[0-2])$")] = None,
    language: Language | None = None,
    author: str | None = None,
    sort: SortKey = "latest",
) -> Response:
    # otherwise the last one would win, whatever the others say
    for name in ("month", "language", "sort"):
        if len(request.query_params.getlist(name)) > 1:
            raise RequestValidationError(
                [{"loc": ("query", name), "msg": "Input should be given once"}]
            )
    settings: Settings = request.app.state.settings
    payload = await services.list_posts(
        session,
        page=page,
        page_size=page_size,
        public_site_url=settings.public_site_url,
        tag=tag,
        month=month,
        language=language,
        author=author,
        with_authors=settings.author_profiles_enabled,
        with_views=settings.view_count_enabled,
        with_likes=settings.reactions_enabled,
        sort=sort,
        likes_enabled=settings.reactions_enabled,
        views_enabled=settings.view_count_enabled,
        follows_enabled=settings.follows_on,
    )
    # Cross-origin reads are allowed on this route only, hence no CORS middleware.
    headers = {"Vary": "Origin"}
    if request.headers.get("origin") == settings.cors_allow_origin:
        headers["Access-Control-Allow-Origin"] = settings.cors_allow_origin
    return cached_json(request, payload, headers)


@router.get("/{slug}", response_model=PostDetail, responses=problem_responses(404))
async def get_post(
    request: Request, session: Annotated[AsyncSession, Depends(get_session)], slug: str
) -> Response:
    settings: Settings = request.app.state.settings
    found = await services.get_post(
        session,
        slug,
        public_site_url=settings.public_site_url,
        with_authors=settings.author_profiles_enabled,
        with_views=settings.view_count_enabled,
        with_likes=settings.reactions_enabled,
    )
    if isinstance(found, str):
        location = str(request.app.url_path_for("get_post", slug=found))
        return Response(
            status_code=301, headers={"Location": location, "Cache-Control": "no-cache"}
        )
    return cached_json(request, found, {})


@browse_router.get("/tags", response_model=TagList)
async def list_tags(
    request: Request,
    session: Annotated[AsyncSession, Depends(get_session)],
    name: str | None = None,
) -> Response:
    return cached_json(request, await services.list_tags(session, name=name), {})


@browse_router.get("/months", response_model=MonthList)
async def list_months(
    request: Request, session: Annotated[AsyncSession, Depends(get_session)]
) -> Response:
    return cached_json(request, await services.list_months(session), {})

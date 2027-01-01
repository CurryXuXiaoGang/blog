from __future__ import annotations

from typing import Annotated, Any

from fastapi import APIRouter, Depends, Request, Response
from sqlalchemy.ext.asyncio import AsyncSession

from app.content.caching import cached_bytes
from app.content.feeds import service
from app.core.db.session import get_session
from app.core.errors import TooManyRequestsError
from app.core.problem import problem_responses

_SITEMAP_TYPE = "application/xml; charset=utf-8"
_FEED_TYPE = "application/atom+xml; charset=utf-8"


def _within_limit(request: Request) -> None:
    state = request.app.state
    if seconds := state.feed_rate.take(state.clock()):
        raise TooManyRequestsError(
            "Too many requests",
            seconds,
            headers={"Cache-Control": "no-store"},
            extra={"code": "feed_busy"},
        )


def _xml_responses(media_type: str) -> dict[int | str, dict[str, Any]]:
    content = {media_type: {"schema": {"type": "string"}}}
    return {200: {"content": content}, **problem_responses(429)}


feeds_router = APIRouter(dependencies=[Depends(_within_limit)])


# HEAD has its own decorator and stays out of the contract: one operationId names one operation.
@feeds_router.head("/sitemap.xml", include_in_schema=False)
@feeds_router.get("/sitemap.xml", response_class=Response, responses=_xml_responses(_SITEMAP_TYPE))
async def read_sitemap(
    request: Request, session: Annotated[AsyncSession, Depends(get_session)]
) -> Response:
    settings = request.app.state.settings
    body = await service.sitemap_xml(
        session,
        public_site_url=settings.public_site_url,
        with_authors=settings.author_profiles_enabled,
    )
    return cached_bytes(request, body, _SITEMAP_TYPE, {})


@feeds_router.head("/feed.xml", include_in_schema=False)
@feeds_router.get("/feed.xml", response_class=Response, responses=_xml_responses(_FEED_TYPE))
async def read_feed(
    request: Request, session: Annotated[AsyncSession, Depends(get_session)]
) -> Response:
    settings = request.app.state.settings
    body = await service.feed_xml(
        session,
        public_site_url=settings.public_site_url,
        with_authors=settings.author_profiles_enabled,
    )
    return cached_bytes(request, body, _FEED_TYPE, {})

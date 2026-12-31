"""The view count endpoints. Browsers call them; the site's own server never does."""

from __future__ import annotations

from typing import Annotated

from fastapi import APIRouter, Depends, Request, Response
from sqlalchemy.ext.asyncio import AsyncSession
from starlette.exceptions import HTTPException

from app.content.caching import cached_json
from app.content.interactions import views_service
from app.content.interactions.schemas import ViewStats
from app.core.client_ip import client_ip
from app.core.db.session import get_session
from app.core.errors import ForbiddenError
from app.core.problem import problem_responses


def _require_switched_on(request: Request) -> None:
    """Switched off, the endpoints do not exist: this runs before anything looks at the reader."""
    if not request.app.state.settings.view_count_enabled:
        raise HTTPException(404)


router = APIRouter(prefix="/posts", dependencies=[Depends(_require_switched_on)])


@router.get("/{slug}/stats", response_model=ViewStats, responses=problem_responses(404))
async def get_post_stats(
    request: Request, session: Annotated[AsyncSession, Depends(get_session)], slug: str
) -> Response:
    return cached_json(request, await views_service.get_stats(session, slug), {})


@router.post("/{slug}/views", status_code=204, responses=problem_responses(403, 404, 429))
async def count_post_view(
    request: Request, session: Annotated[AsyncSession, Depends(get_session)], slug: str
) -> None:
    state = request.app.state
    # as for the authoring API: a write must come from this very site
    if request.headers.get("origin") != state.settings.public_site_url:
        raise ForbiddenError("请求来源不被允许", extra={"code": "origin_not_allowed"})
    ip, now = client_ip(request), state.clock()
    views_service.check_rate(
        ip, now, per_address=state.view_address_rate, site=state.view_site_rate
    )
    await views_service.record_view(
        session,
        slug,
        ip=ip,
        user_agent=request.headers.get("user-agent", ""),
        now=now,
        dedupe=state.view_dedupe,
    )

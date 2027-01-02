"""Following authors, all under /me: only the reader can see whom they follow."""

from __future__ import annotations

from collections.abc import Callable, Coroutine
from typing import Annotated, Any

from fastapi import APIRouter, Depends, Query, Request, Response
from sqlalchemy.ext.asyncio import AsyncSession
from starlette.exceptions import HTTPException

from app.content.follows import service
from app.content.follows.schemas import (
    FollowedPostPage,
    FollowInput,
    FollowPage,
    FollowQuery,
    FollowState,
)
from app.core.auth import Identity
from app.core.config import Settings
from app.core.db.session import get_session
from app.core.places import is_site_owner
from app.core.problem import problem_responses
from app.core.readers import ReaderRoute, require_reader


def _require_switched_on(request: Request) -> None:
    """Switched off, the endpoints do not exist: this runs before anything looks at the reader."""
    if not request.app.state.settings.follows_on:
        raise HTTPException(404)


class _FollowRoute(ReaderRoute):
    """A dependency would come too late: `ReaderRoute` authenticates before any of them."""

    def get_route_handler(self) -> Callable[[Request], Coroutine[Any, Any, Response]]:
        handler = super().get_route_handler()

        async def switched(request: Request) -> Response:
            _require_switched_on(request)
            return await handler(request)

        return switched


_Reader = Annotated[Identity, Depends(require_reader)]
_Session = Annotated[AsyncSession, Depends(get_session)]


def _own_id(request: Request, identity: _Reader) -> str | None:
    """The reader as an author: the site owner's posts and profile carry no account id."""
    return None if is_site_owner(request, identity.sub) else identity.sub


_OwnId = Annotated[str | None, Depends(_own_id)]


def _limit_writes(request: Request, identity: _Reader) -> None:
    state = request.app.state
    service.check_rate(
        identity.sub,
        state.clock(),
        per_minute=state.follow_minute_rate,
        per_day=state.follow_daily_rate,
    )


follows_router = APIRouter(
    prefix="/me/follows", route_class=_FollowRoute, dependencies=[Depends(require_reader)]
)


@follows_router.put(
    "",
    dependencies=[Depends(_limit_writes)],
    responses=problem_responses(400, 401, 403, 404, 408, 409, 413, 429, 503),
)
async def set_follow(
    session: _Session, identity: _Reader, own_id: _OwnId, body: FollowInput
) -> FollowState:
    return await service.set_following(session, identity, own_id, body.handle, body.following)


# a POST so that the author is not in the address; it writes nothing and counts for nothing
@follows_router.post("/state", responses=problem_responses(400, 401, 403, 404, 408, 413, 429, 503))
async def get_follow_state(
    session: _Session, identity: _Reader, own_id: _OwnId, body: FollowQuery
) -> FollowState:
    return await service.get_state(session, identity.sub, own_id, body.handle)


@follows_router.get("", responses=problem_responses(400, 401, 404, 503))
async def list_follows(
    session: _Session,
    identity: _Reader,
    page: Annotated[int, Query(ge=1)] = 1,
    page_size: Annotated[int, Query(ge=1, le=50)] = 10,
) -> FollowPage:
    return await service.list_followed(session, identity.sub, page=page, page_size=page_size)


@follows_router.get("/posts", responses=problem_responses(400, 401, 404, 503))
async def list_followed_posts(
    request: Request,
    session: _Session,
    identity: _Reader,
    page: Annotated[int, Query(ge=1)] = 1,
) -> FollowedPostPage:
    settings: Settings = request.app.state.settings
    return await service.list_followed_posts(
        session,
        identity.sub,
        page=page,
        public_site_url=settings.public_site_url,
        with_views=settings.view_count_enabled,
        with_likes=settings.reactions_enabled,
    )

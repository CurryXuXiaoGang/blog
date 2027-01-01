"""Likes and favorites: the public number of likes, and each reader's own under /me."""

from __future__ import annotations

from collections.abc import Callable, Coroutine
from typing import Annotated, Any

from fastapi import APIRouter, Depends, Query, Request, Response
from pydantic import AwareDatetime
from sqlalchemy.ext.asyncio import AsyncSession
from starlette.exceptions import HTTPException

from app.content.caching import cached_json
from app.content.interactions import reactions_service
from app.content.interactions.models import PostFavorite, PostLike
from app.content.interactions.schemas import (
    FavoritePage,
    LikeCount,
    OfflineReactionPage,
    ReactionState,
)
from app.core.auth import Identity
from app.core.db.session import get_session
from app.core.problem import problem_responses
from app.core.readers import ReaderRoute, require_reader


def _require_switched_on(request: Request) -> None:
    """Switched off, the endpoints do not exist: this runs before anything looks at the reader."""
    if not request.app.state.settings.reactions_enabled:
        raise HTTPException(404)


class _ReactionRoute(ReaderRoute):
    """A dependency would come too late: `ReaderRoute` authenticates before any of them."""

    def get_route_handler(self) -> Callable[[Request], Coroutine[Any, Any, Response]]:
        handler = super().get_route_handler()

        async def switched(request: Request) -> Response:
            _require_switched_on(request)
            return await handler(request)

        return switched


_Reader = Annotated[Identity, Depends(require_reader)]
_Session = Annotated[AsyncSession, Depends(get_session)]


def _limit_writes(request: Request, identity: _Reader) -> None:
    state = request.app.state
    reactions_service.check_rate(
        identity.sub,
        state.clock(),
        per_minute=state.reaction_minute_rate,
        per_day=state.reaction_daily_rate,
    )


public_reactions_router = APIRouter(prefix="/posts", dependencies=[Depends(_require_switched_on)])
reactions_router = APIRouter(
    prefix="/me", route_class=_ReactionRoute, dependencies=[Depends(require_reader)]
)
_LIMITED = [Depends(_limit_writes)]
_READ_ERRORS = problem_responses(401, 404, 503)
_WRITE_ERRORS = problem_responses(401, 403, 404, 429, 503)


@public_reactions_router.get(
    "/{slug}/likes", response_model=LikeCount, responses=problem_responses(404)
)
async def get_post_likes(request: Request, session: _Session, slug: str) -> Response:
    return cached_json(request, await reactions_service.get_likes(session, slug), {})


@reactions_router.get("/posts/{slug}", responses=_READ_ERRORS)
async def get_my_reactions(session: _Session, identity: _Reader, slug: str) -> ReactionState:
    return await reactions_service.get_state(session, slug, identity.sub)


@reactions_router.put("/posts/{slug}/like", dependencies=_LIMITED, responses=_WRITE_ERRORS)
async def like_post(session: _Session, identity: _Reader, slug: str) -> ReactionState:
    return await reactions_service.add_reaction(session, slug, identity, PostLike)


@reactions_router.delete("/posts/{slug}/like", dependencies=_LIMITED, responses=_WRITE_ERRORS)
async def unlike_post(session: _Session, identity: _Reader, slug: str) -> ReactionState:
    return await reactions_service.remove_reaction(session, slug, identity, PostLike)


@reactions_router.put("/posts/{slug}/favorite", dependencies=_LIMITED, responses=_WRITE_ERRORS)
async def favorite_post(session: _Session, identity: _Reader, slug: str) -> ReactionState:
    return await reactions_service.add_reaction(session, slug, identity, PostFavorite)


@reactions_router.delete("/posts/{slug}/favorite", dependencies=_LIMITED, responses=_WRITE_ERRORS)
async def unfavorite_post(session: _Session, identity: _Reader, slug: str) -> ReactionState:
    return await reactions_service.remove_reaction(session, slug, identity, PostFavorite)


@reactions_router.get("/favorites", responses=problem_responses(400, 401, 404, 503))
async def list_my_favorites(
    session: _Session,
    identity: _Reader,
    page: Annotated[int, Query(ge=1)] = 1,
    page_size: Annotated[int, Query(ge=1, le=50)] = 10,
) -> FavoritePage:
    return await reactions_service.list_favorites(
        session, identity.sub, page=page, page_size=page_size
    )


@reactions_router.get("/offline-reactions", responses=problem_responses(400, 401, 404, 503))
async def list_my_offline_reactions(
    session: _Session,
    identity: _Reader,
    page: Annotated[int, Query(ge=1)] = 1,
    page_size: Annotated[int, Query(ge=1, le=50)] = 10,
) -> OfflineReactionPage:
    return await reactions_service.list_offline(
        session, identity.sub, page=page, page_size=page_size
    )


@reactions_router.delete(
    "/offline-reactions/like",
    status_code=204,
    dependencies=_LIMITED,
    responses=problem_responses(400, 401, 403, 404, 429, 503),
)
async def remove_offline_like(
    session: _Session, identity: _Reader, reacted_at: AwareDatetime
) -> None:
    await reactions_service.remove_offline(session, reacted_at, identity, PostLike)


@reactions_router.delete(
    "/offline-reactions/favorite",
    status_code=204,
    dependencies=_LIMITED,
    responses=problem_responses(400, 401, 403, 404, 429, 503),
)
async def remove_offline_favorite(
    session: _Session, identity: _Reader, reacted_at: AwareDatetime
) -> None:
    await reactions_service.remove_offline(session, reacted_at, identity, PostFavorite)

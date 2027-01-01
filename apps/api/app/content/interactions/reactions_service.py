"""Likes and favorites. A reader's own are only ever looked up by that reader's account."""

from __future__ import annotations

from contextlib import suppress
from datetime import UTC, datetime
from typing import Literal, cast

from sqlalchemy.ext.asyncio import AsyncSession

from app.content.interactions import repositories
from app.content.interactions.models import PostFavorite, PostLike
from app.content.interactions.schemas import (
    Favorite,
    FavoritePage,
    LikeCount,
    OfflineReaction,
    OfflineReactionPage,
    ReactionState,
)
from app.content.models import Language
from app.content.services import published_id
from app.core.auth import Identity
from app.core.errors import TooManyRequestsError
from app.core.quota import KeyedWindowCounter
from app.core.readers import begin_write, ensure_reader, find_reader, refresh_nickname


def check_rate(
    user_id: str, now: datetime, *, per_minute: KeyedWindowCounter, per_day: KeyedWindowCounter
) -> None:
    # in this order, so that what the minute refuses takes nothing from the day's allowance
    seconds = per_minute.take(user_id, now) or per_day.take(user_id, now)
    if seconds:
        raise TooManyRequestsError("Too many requests", seconds, extra={"code": "reactions_busy"})


async def get_likes(session: AsyncSession, slug: str) -> LikeCount:
    post_id = await published_id(session, slug)
    return LikeCount(likes=await repositories.count_likes(session, post_id))


async def get_state(session: AsyncSession, slug: str, user_id: str) -> ReactionState:
    post_id = await published_id(session, slug)
    liked, favorited = await repositories.find_reactions(session, user_id, post_id)
    return ReactionState(liked=liked, favorited=favorited)


async def add_reaction(
    session: AsyncSession, slug: str, identity: Identity, kind: type[PostLike | PostFavorite]
) -> ReactionState:
    await begin_write(session, identity.sub)
    post_id = await published_id(session, slug)
    await ensure_reader(session, identity)
    await repositories.add_reaction(session, kind, identity.sub, post_id)
    liked, favorited = await repositories.find_reactions(session, identity.sub, post_id)
    await session.commit()
    return ReactionState(liked=liked, favorited=favorited)


async def remove_reaction(
    session: AsyncSession, slug: str, identity: Identity, kind: type[PostLike | PostFavorite]
) -> ReactionState:
    await begin_write(session, identity.sub)
    post_id = await published_id(session, slug)
    # a cancel never makes a reader (D33)
    if reader := await find_reader(session, identity.sub):
        await refresh_nickname(session, reader, identity)
    await repositories.remove_reaction(session, kind, identity.sub, post_id)
    liked, favorited = await repositories.find_reactions(session, identity.sub, post_id)
    await session.commit()
    return ReactionState(liked=liked, favorited=favorited)


async def remove_offline(
    session: AsyncSession,
    reacted_at: datetime,
    identity: Identity,
    kind: type[PostLike | PostFavorite],
) -> None:
    """The post is never looked at, so the answer cannot tell whether there is one."""
    await begin_write(session, identity.sub)
    # a cancel never makes a reader (D33)
    if reader := await find_reader(session, identity.sub):
        await refresh_nickname(session, reader, identity)
    # a time the database cannot hold is the time of no record
    with suppress(OverflowError):
        at = reacted_at.astimezone(UTC)
        await repositories.remove_reactions_at(session, kind, identity.sub, at)
    await session.commit()


async def list_offline(
    session: AsyncSession, user_id: str, *, page: int, page_size: int
) -> OfflineReactionPage:
    total = await repositories.count_offline_reactions(session, user_id)
    offset = (page - 1) * page_size
    # past the end there is nothing to fetch, as in `list_favorites`
    rows = (
        await repositories.list_offline_reactions(session, user_id, offset=offset, limit=page_size)
        if offset < total
        else []
    )
    return OfflineReactionPage(
        items=[
            OfflineReaction(
                kind=cast(Literal["like", "favorite"], kind),  # the query's own literals
                reacted_at=reacted_at.astimezone(UTC),
            )
            for kind, reacted_at in rows
        ],
        page=page,
        page_size=page_size,
        total=total,
    )


async def list_favorites(
    session: AsyncSession, user_id: str, *, page: int, page_size: int
) -> FavoritePage:
    total = await repositories.count_favorites(session, user_id)
    offset = (page - 1) * page_size
    # past the end there is nothing to fetch, and a huge page would overflow the database offset
    rows = (
        await repositories.list_favorites(session, user_id, offset=offset, limit=page_size)
        if offset < total
        else []
    )
    return FavoritePage(
        items=[
            Favorite(
                slug=slug,
                title=title,
                language=cast(Language, language),  # the column's check allows nothing else
                favorited_at=favorited_at.astimezone(UTC),
            )
            for slug, title, language, favorited_at in rows
        ],
        page=page,
        page_size=page_size,
        total=total,
    )

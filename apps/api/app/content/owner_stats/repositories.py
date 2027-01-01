"""Reads for the site owner's console: numbers, times and titles of public posts, never which
post an account read, liked or kept."""

from __future__ import annotations

from collections.abc import Sequence
from datetime import date, datetime

from sqlalchemy import Row, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.content.interactions.models import PostFavorite, PostLike, PostViewCount, SiteViewDay
from app.content.models import Post, PostStatus
from app.core.db.ownership import owned_by


async def first_view_day(session: AsyncSession) -> date | None:
    return await session.scalar(select(func.min(SiteViewDay.day)))


async def views_by_day(session: AsyncSession, start: date, end: date) -> dict[date, int]:
    """The days from `start` until before `end` that have a total."""
    statement = select(SiteViewDay.day, SiteViewDay.views).where(
        SiteViewDay.day >= start, SiteViewDay.day < end
    )
    return {day: views for day, views in await session.execute(statement)}


async def top_posts(session: AsyncSession, limit: int) -> Sequence[Row[str, int]]:
    """The published posts read most."""
    statement = (
        select(Post.title, PostViewCount.views)
        .join(PostViewCount, PostViewCount.post_id == Post.id)
        .where(Post.status == PostStatus.PUBLISHED, PostViewCount.views > 0)
        .order_by(PostViewCount.views.desc(), Post.id)
        .limit(limit)
    )
    return (await session.execute(statement)).all()


async def count_published(session: AsyncSession, owner_id: str | None) -> int:
    """One writer's; None is the site owner."""
    statement = select(func.count()).where(
        owned_by(Post.user_id, owner_id), Post.status == PostStatus.PUBLISHED
    )
    return (await session.execute(statement)).scalar_one()


async def publication_times(
    session: AsyncSession, owner_id: str | None, limit: int
) -> Sequence[datetime | None]:
    """When one writer's published posts were first published, newest first."""
    statement = (
        select(Post.published_at)
        .where(owned_by(Post.user_id, owner_id), Post.status == PostStatus.PUBLISHED)
        .order_by(Post.published_at.desc())
        .limit(limit)
    )
    return (await session.scalars(statement)).all()


async def count_reactions(session: AsyncSession, user_id: str) -> int:
    """How many likes and favorites the account has, on whatever posts."""
    total = 0
    for kind in (PostLike, PostFavorite):
        statement = select(func.count()).select_from(kind).where(kind.user_id == user_id)
        total += (await session.execute(statement)).scalar_one()
    return total

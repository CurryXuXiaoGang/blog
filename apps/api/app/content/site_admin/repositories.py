"""Every writer's public posts: the site owner's admin pages are about all of them, so no query
here is limited to one account."""

from __future__ import annotations

import uuid
from collections.abc import Sequence
from datetime import datetime

from sqlalchemy import ColumnElement, Row, and_, exists, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.content.authors.models import AuthorProfile
from app.content.models import Post, PostSlug, PostStatus
from app.core.db.ownership import same_owner
from app.core.writers import REMOVED_OWNER, AuthorAccount, WritingStop


def _been_public() -> ColumnElement[bool]:
    return and_(
        Post.status.in_((PostStatus.PUBLISHED, PostStatus.UNPUBLISHED)),
        # not `!=`, which would leave out the site owner's NULL
        Post.user_id.is_distinct_from(REMOVED_OWNER),
    )


async def count_public(session: AsyncSession) -> int:
    statement = select(func.count()).select_from(Post).where(_been_public())
    return (await session.execute(statement)).scalar_one()


async def list_public(
    session: AsyncSession, *, offset: int, limit: int
) -> Sequence[Row[Post, str | None, str | None]]:
    """Each with its current slug and its writer's pen name; newest first publication first."""
    statement = (
        select(Post, PostSlug.slug, AuthorProfile.name)
        .outerjoin(PostSlug, (PostSlug.post_id == Post.id) & PostSlug.is_current)
        .outerjoin(AuthorProfile, same_owner(Post.user_id, AuthorProfile.user_id))
        .where(_been_public())
        .order_by(Post.published_at.desc(), Post.id.desc())
        .offset(offset)
        .limit(limit)
    )
    return (await session.execute(statement)).all()


async def find_owner(session: AsyncSession, post_id: uuid.UUID) -> Row[str | None] | None:
    """Whose the post is, if it has been public and its writer has not removed it. Locks nothing."""
    statement = select(Post.user_id).where(Post.id == post_id, _been_public())
    return (await session.execute(statement)).one_or_none()


async def list_writers(
    session: AsyncSession, *, offset: int, limit: int
) -> Sequence[Row[uuid.UUID | None, str | None, str | None, datetime, int, datetime | None]]:
    """Each with the profile's id, pen name and handle, since when, how many of their posts are
    public, and since when they are stopped; who started first comes first."""
    posts = (
        select(func.count())
        .select_from(Post)
        .where(Post.user_id == AuthorAccount.user_id, Post.status == PostStatus.PUBLISHED)
        .scalar_subquery()
    )
    statement = (
        select(
            AuthorProfile.id,
            AuthorProfile.name,
            AuthorProfile.handle,
            AuthorAccount.created_at,
            posts,
            WritingStop.stopped_at,
        )
        .outerjoin(AuthorProfile, AuthorProfile.user_id == AuthorAccount.user_id)
        .outerjoin(WritingStop, WritingStop.user_id == AuthorAccount.user_id)
        # the account id only settles the order of two who started at the same moment
        .order_by(AuthorAccount.created_at, AuthorAccount.user_id)
        .offset(offset)
        .limit(limit)
    )
    return (await session.execute(statement)).all()


def _departed() -> ColumnElement[bool]:
    return ~exists().where(AuthorAccount.user_id == WritingStop.user_id)


async def count_departed_stops(session: AsyncSession) -> int:
    statement = select(func.count()).select_from(WritingStop).where(_departed())
    return (await session.execute(statement)).scalar_one()


async def list_departed_stops(
    session: AsyncSession, *, offset: int, limit: int
) -> Sequence[datetime]:
    """Since when each of those was stopped who have left; earliest first."""
    statement = (
        select(WritingStop.stopped_at)
        .where(_departed())
        .order_by(WritingStop.stopped_at)
        .offset(offset)
        .limit(limit)
    )
    return (await session.scalars(statement)).all()


async def find_account(session: AsyncSession, profile_id: uuid.UUID) -> str | None:
    """Whose profile it is; None for the site owner's as for one that is not there."""
    return await session.scalar(select(AuthorProfile.user_id).where(AuthorProfile.id == profile_id))


async def find_stopped_account(session: AsyncSession, stopped_at: datetime) -> str | None:
    """Whose stop has this time; no two have the same. Locks nothing."""
    return await session.scalar(
        select(WritingStop.user_id).where(WritingStop.stopped_at == stopped_at)
    )


async def find_profile_id(session: AsyncSession, user_id: str) -> uuid.UUID | None:
    return await session.scalar(select(AuthorProfile.id).where(AuthorProfile.user_id == user_id))

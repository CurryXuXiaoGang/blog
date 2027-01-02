"""Every writer's public posts: the site owner's admin pages are about all of them, so no query
here is limited to one account."""

from __future__ import annotations

import uuid
from collections.abc import Sequence

from sqlalchemy import ColumnElement, Row, and_, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.content.authors.models import AuthorProfile
from app.content.models import Post, PostSlug, PostStatus
from app.core.db.ownership import same_owner
from app.core.writers import REMOVED_OWNER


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

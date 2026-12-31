from __future__ import annotations

from collections.abc import Sequence

from sqlalchemy import Row, Select, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.content.authors.models import AuthorProfile
from app.content.models import Post, PostStatus


def _with_post_counts() -> Select[AuthorProfile, int]:
    """Each profile with how many published posts it has."""
    return (
        select(AuthorProfile, func.count(Post.id))
        .outerjoin(
            Post,
            # NULL, the site owner, matches NULL
            Post.user_id.is_not_distinct_from(AuthorProfile.user_id)
            & (Post.status == PostStatus.PUBLISHED),
        )
        .group_by(AuthorProfile.id)
    )


async def list_published_authors(session: AsyncSession) -> Sequence[Row[AuthorProfile, int]]:
    """Those with a published post: the site owner first, then by first publication."""
    statement = (
        _with_post_counts()
        .having(func.count(Post.id) > 0)
        .order_by(
            AuthorProfile.user_id.is_not(None),
            func.min(Post.published_at),
            AuthorProfile.handle,
        )
    )
    return (await session.execute(statement)).all()


async def find_author(session: AsyncSession, handle: str) -> Row[AuthorProfile, int] | None:
    statement = _with_post_counts().where(AuthorProfile.handle == handle)
    return (await session.execute(statement)).one_or_none()

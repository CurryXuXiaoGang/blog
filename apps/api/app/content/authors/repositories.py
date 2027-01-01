from __future__ import annotations

from collections.abc import Sequence

from sqlalchemy import Row, Select, Text, func, literal, select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.content.authors.models import AuthorProfile
from app.content.interactions.models import PostViewCount
from app.content.models import Post, PostStatus
from app.core.db.ownership import same_owner


def _with_post_counts() -> Select[AuthorProfile, int]:
    """Each profile with how many published posts it has."""
    return (
        select(AuthorProfile, func.count(Post.id))
        .outerjoin(
            Post,
            # NULL, the site owner, matches NULL
            same_owner(Post.user_id, AuthorProfile.user_id) & (Post.status == PostStatus.PUBLISHED),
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


async def sum_views(session: AsyncSession, user_id: str | None) -> int:
    """How often the writer's published posts have been read; NULL is the site owner."""
    statement = (
        select(func.coalesce(func.sum(PostViewCount.views), 0))
        .join(Post, Post.id == PostViewCount.post_id)
        .where(
            same_owner(Post.user_id, literal(user_id, Text)), Post.status == PostStatus.PUBLISHED
        )
    )
    # PostgreSQL sums bigint into numeric
    return int((await session.execute(statement)).scalar_one())


async def find_profile(session: AsyncSession, user_id: str | None) -> AuthorProfile | None:
    """The writer's own; NULL is the site owner."""
    statement = select(AuthorProfile).where(AuthorProfile.user_id.is_not_distinct_from(user_id))
    return await session.scalar(statement)


async def update_profile(
    session: AsyncSession, user_id: str | None, *, name: str, bio: str
) -> None:
    await session.execute(
        update(AuthorProfile)
        .where(AuthorProfile.user_id.is_not_distinct_from(user_id))
        .values(name=name, bio=bio)
    )


def is_name_conflict(error: IntegrityError) -> bool:
    """Whether another author has the name; no other integrity error means that."""
    diagnostics = getattr(error.orig, "diag", None)
    return getattr(diagnostics, "constraint_name", None) == "uq_author_profiles_lower_name"

from __future__ import annotations

from collections.abc import Sequence

from sqlalchemy import Row, Select, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.content.models import Post, PostSlug, PostStatus


def _published() -> Select[Post, str]:
    """Published posts, each with its current slug."""
    return (
        select(Post, PostSlug.slug)
        .join(PostSlug, (PostSlug.post_id == Post.id) & PostSlug.is_current)
        .where(Post.status == PostStatus.PUBLISHED)
    )


async def count_published(session: AsyncSession) -> int:
    statement = select(func.count()).select_from(_published().subquery())
    return (await session.execute(statement)).scalar_one()


async def list_published(
    session: AsyncSession, *, offset: int, limit: int
) -> Sequence[Row[Post, str]]:
    statement = (
        _published().order_by(Post.published_at.desc(), Post.id.desc()).offset(offset).limit(limit)
    )
    return (await session.execute(statement)).all()

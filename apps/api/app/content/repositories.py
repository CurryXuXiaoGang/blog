from __future__ import annotations

from collections.abc import Sequence

from sqlalchemy import Row, Select, func, select, tuple_
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import aliased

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


async def find_published(session: AsyncSession, slug: str) -> Row[Post, str] | None:
    """The published post that uses or once used `slug`, with its current slug."""
    requested = aliased(PostSlug)
    statement = (
        _published().join(requested, requested.post_id == Post.id).where(requested.slug == slug)
    )
    return (await session.execute(statement)).one_or_none()


async def find_neighbour(
    session: AsyncSession, post: Post, *, newer: bool
) -> Row[Post, str] | None:
    """The published post right after (`newer`) or right before `post` in publication order."""
    key = tuple_(Post.published_at, Post.id)
    here = (post.published_at, post.id)
    statement = _published()
    if newer:
        statement = statement.where(key > here).order_by(Post.published_at, Post.id)
    else:
        statement = statement.where(key < here).order_by(Post.published_at.desc(), Post.id.desc())
    return (await session.execute(statement.limit(1))).one_or_none()

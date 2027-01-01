from __future__ import annotations

import uuid
from collections.abc import Sequence
from datetime import date, datetime

from sqlalchemy import Row, Select, Subquery, delete, exists, func, literal, select, union_all
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.content.interactions.models import (
    PostFavorite,
    PostLike,
    PostViewCount,
    SiteViewDay,
)
from app.content.models import Post, PostSlug, PostStatus


async def find_views(session: AsyncSession, post_id: uuid.UUID) -> int:
    statement = select(PostViewCount.views).where(PostViewCount.post_id == post_id)
    return (await session.execute(statement)).scalar_one_or_none() or 0


async def add_view(session: AsyncSession, post_id: uuid.UUID) -> None:
    """In one statement, so that requests arriving together cannot lose a count."""
    statement = (
        insert(PostViewCount)
        .values(post_id=post_id, views=1)
        .on_conflict_do_update(
            index_elements=[PostViewCount.post_id],
            set_={"views": PostViewCount.views + 1, "updated_at": func.now()},
        )
    )
    await session.execute(statement)


async def add_site_view(session: AsyncSession, day: date) -> None:
    statement = (
        insert(SiteViewDay)
        .values(day=day, views=1)
        .on_conflict_do_update(
            index_elements=[SiteViewDay.day],
            set_={"views": SiteViewDay.views + 1},
        )
    )
    await session.execute(statement)


async def count_likes(session: AsyncSession, post_id: uuid.UUID) -> int:
    statement = select(func.count()).select_from(PostLike).where(PostLike.post_id == post_id)
    return (await session.execute(statement)).scalar_one()


# What one reader liked or keeps: each of these takes the account whose it is.


async def find_reactions(
    session: AsyncSession, user_id: str, post_id: uuid.UUID
) -> Row[bool, bool]:
    """Whether the reader likes the post, and whether it is a favorite."""
    statement = select(
        exists().where(PostLike.user_id == user_id, PostLike.post_id == post_id),
        exists().where(PostFavorite.user_id == user_id, PostFavorite.post_id == post_id),
    )
    return (await session.execute(statement)).one()


async def add_reaction(
    session: AsyncSession, kind: type[PostLike | PostFavorite], user_id: str, post_id: uuid.UUID
) -> None:
    """Nothing when it is there already, which keeps its time."""
    statement = insert(kind).values(post_id=post_id, user_id=user_id)
    await session.execute(
        statement.on_conflict_do_nothing(index_elements=[kind.post_id, kind.user_id])
    )


async def remove_reaction(
    session: AsyncSession, kind: type[PostLike | PostFavorite], user_id: str, post_id: uuid.UUID
) -> None:
    await session.execute(delete(kind).where(kind.user_id == user_id, kind.post_id == post_id))


async def remove_reactions_at(
    session: AsyncSession, kind: type[PostLike | PostFavorite], user_id: str, at: datetime
) -> None:
    await session.execute(delete(kind).where(kind.user_id == user_id, kind.created_at == at))


def _favorites(user_id: str) -> Select[str, str, str, datetime]:
    """The reader's favorites that are published now, each with its current slug."""
    return (
        select(PostSlug.slug, Post.title, Post.language, PostFavorite.created_at)
        .join(Post, Post.id == PostFavorite.post_id)
        .join(PostSlug, (PostSlug.post_id == Post.id) & PostSlug.is_current)
        .where(PostFavorite.user_id == user_id, Post.status == PostStatus.PUBLISHED)
    )


async def count_favorites(session: AsyncSession, user_id: str) -> int:
    statement = select(func.count()).select_from(_favorites(user_id).subquery())
    return (await session.execute(statement)).scalar_one()


async def list_favorites(
    session: AsyncSession, user_id: str, *, offset: int, limit: int
) -> Sequence[Row[str, str, str, datetime]]:
    """Newest favorite first."""
    statement = (
        _favorites(user_id)
        .order_by(PostFavorite.created_at.desc(), PostFavorite.post_id.desc())
        .offset(offset)
        .limit(limit)
    )
    return (await session.execute(statement)).all()


def _offline(user_id: str) -> Subquery:
    """The reader's likes and favorites on posts that are not published now."""
    marked = [
        select(kind.post_id, literal(name).label("kind"), kind.created_at)
        .join(Post, Post.id == kind.post_id)
        .where(kind.user_id == user_id, Post.status != PostStatus.PUBLISHED)
        for kind, name in ((PostLike, "like"), (PostFavorite, "favorite"))
    ]
    return union_all(*marked).subquery()


async def count_offline_reactions(session: AsyncSession, user_id: str) -> int:
    statement = select(func.count()).select_from(_offline(user_id))
    return (await session.execute(statement)).scalar_one()


async def list_offline_reactions(
    session: AsyncSession, user_id: str, *, offset: int, limit: int
) -> Sequence[Row[str, datetime]]:
    """Newest first: "like" or "favorite", and when; nothing of the post itself."""
    offline = _offline(user_id)
    statement = (
        select(offline.c.kind, offline.c.created_at)
        .order_by(offline.c.created_at.desc(), offline.c.post_id.desc(), offline.c.kind.desc())
        .offset(offset)
        .limit(limit)
    )
    return (await session.execute(statement)).all()


async def list_reactions(
    session: AsyncSession, user_id: str, kind: type[PostLike | PostFavorite]
) -> Sequence[Row[str | None, str | None, datetime]]:
    """All of the reader's, newest first; without slug and title where the post is not published."""
    statement = (
        select(PostSlug.slug, Post.title, kind.created_at)
        .select_from(kind)
        .outerjoin(Post, (Post.id == kind.post_id) & (Post.status == PostStatus.PUBLISHED))
        .outerjoin(PostSlug, (PostSlug.post_id == Post.id) & PostSlug.is_current)
        .where(kind.user_id == user_id)
        .order_by(kind.created_at.desc(), kind.post_id.desc())
    )
    return (await session.execute(statement)).all()


async def erase_reactions(session: AsyncSession, user_id: str) -> None:
    for kind in (PostLike, PostFavorite):
        await session.execute(delete(kind).where(kind.user_id == user_id))

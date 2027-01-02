"""Follows. Whose are only ever looked up by that reader's account."""

from __future__ import annotations

import uuid
from collections.abc import Sequence
from datetime import datetime

from sqlalchemy import ColumnElement, Row, delete, exists, func, or_, select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.content.authors.models import AuthorProfile
from app.content.follows.models import AuthorFollow
from app.content.models import Post, PostStatus
from app.core.db.ownership import owned_by, same_owner


async def find_profile(session: AsyncSession, handle: str, *, lock: bool) -> AuthorProfile | None:
    """With `lock`, the profile cannot be removed until the transaction ends (design D15)."""
    statement = select(AuthorProfile).where(AuthorProfile.handle == handle)
    if lock:
        statement = statement.with_for_update(read=True, key_share=True)
    return await session.scalar(statement)


async def count_published(session: AsyncSession, author_user_id: str | None) -> int:
    statement = (
        select(func.count())
        .select_from(Post)
        .where(owned_by(Post.user_id, author_user_id), Post.status == PostStatus.PUBLISHED)
    )
    return (await session.execute(statement)).scalar_one()


async def is_following(session: AsyncSession, user_id: str, author_id: uuid.UUID) -> bool:
    statement = select(
        exists().where(AuthorFollow.user_id == user_id, AuthorFollow.author_id == author_id)
    )
    return (await session.execute(statement)).scalar_one()


async def add_follow(session: AsyncSession, user_id: str, author_id: uuid.UUID) -> None:
    """Nothing when it is there already, which keeps its time."""
    statement = insert(AuthorFollow).values(user_id=user_id, author_id=author_id)
    await session.execute(
        statement.on_conflict_do_nothing(
            index_elements=[AuthorFollow.user_id, AuthorFollow.author_id]
        )
    )


async def remove_follow(session: AsyncSession, user_id: str, handle: str) -> None:
    author = select(AuthorProfile.id).where(AuthorProfile.handle == handle).scalar_subquery()
    await session.execute(
        delete(AuthorFollow).where(
            AuthorFollow.user_id == user_id, AuthorFollow.author_id == author
        )
    )


async def count_followed(session: AsyncSession, user_id: str) -> int:
    statement = (
        select(func.count()).select_from(AuthorFollow).where(AuthorFollow.user_id == user_id)
    )
    return (await session.execute(statement)).scalar_one()


async def list_followed(
    session: AsyncSession, user_id: str, *, offset: int, limit: int
) -> Sequence[Row[str, str, datetime, bool]]:
    """Whom the reader follows, last followed first, each with whether they have a published
    post."""
    published = exists().where(
        same_owner(Post.user_id, AuthorProfile.user_id), Post.status == PostStatus.PUBLISHED
    )
    statement = (
        select(
            AuthorProfile.handle,
            AuthorProfile.name,
            AuthorFollow.created_at,
            published.label("published"),
        )
        .join(AuthorFollow, AuthorFollow.author_id == AuthorProfile.id)
        .where(AuthorFollow.user_id == user_id)
        .order_by(AuthorFollow.created_at.desc(), AuthorFollow.author_id.desc())
        .offset(offset)
        .limit(limit)
    )
    return (await session.execute(statement)).all()


async def list_all(session: AsyncSession, user_id: str) -> Sequence[Row[str, str, datetime]]:
    """All of the reader's, last followed first, for the export."""
    statement = (
        select(AuthorProfile.name, AuthorProfile.handle, AuthorFollow.created_at)
        .join(AuthorFollow, AuthorFollow.author_id == AuthorProfile.id)
        .where(AuthorFollow.user_id == user_id)
        .order_by(AuthorFollow.created_at.desc(), AuthorFollow.author_id.desc())
    )
    return (await session.execute(statement)).all()


async def _erase(session: AsyncSession, which: ColumnElement[bool]) -> None:
    # locked first, by one statement and in the one order every erasure takes: then no two of them
    # ever wait for each other (add-author-follows D29)
    await session.execute(
        select(AuthorFollow.user_id)
        .where(which)
        .order_by(AuthorFollow.user_id, AuthorFollow.author_id)
        .with_for_update()
    )
    await session.execute(delete(AuthorFollow).where(which))


async def erase_follows(session: AsyncSession, user_id: str) -> None:
    """Whom this account follows."""
    await _erase(session, AuthorFollow.user_id == user_id)


async def erase_followers(
    session: AsyncSession, author_id: uuid.UUID, *, and_follows_of: str | None
) -> None:
    """Who follows this author, and with `and_follows_of` also whom that account follows: both
    at once, as two rounds of locks would not be in order."""
    which: ColumnElement[bool] = AuthorFollow.author_id == author_id
    if and_follows_of is not None:
        which = or_(which, AuthorFollow.user_id == and_follows_of)
    await _erase(session, which)

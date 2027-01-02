"""Follows. Whose are only ever looked up by that reader's account."""

from __future__ import annotations

import uuid

from sqlalchemy import delete, exists, func, select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.content.authors.models import AuthorProfile
from app.content.follows.models import AuthorFollow
from app.content.models import Post, PostStatus
from app.core.db.ownership import owned_by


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

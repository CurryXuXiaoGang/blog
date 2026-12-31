"""The statements of an author's leaving. Every ownership condition goes through `_written_by`."""

from __future__ import annotations

from collections.abc import Sequence

from sqlalchemy import ColumnElement, SQLColumnExpression, delete, func, select, update
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.content.author_data.models import RetiredHandle
from app.content.authors.models import AuthorProfile
from app.content.media.models import Media
from app.content.models import Post, PostStatus, PostWorkingCopy
from app.core.writers import REMOVED_OWNER, AuthorAccount

# what a removed publication shows: neither column may be empty
_REMOVED_TEXT = "已删除"


def _written_by(
    column: SQLColumnExpression[str] | SQLColumnExpression[str | None], user_id: str
) -> ColumnElement[bool]:
    """Plain equality with an account id, never `owned_by`: NULL is the site owner, whose rows
    nothing here may match."""
    return column == user_id


async def remove_posts(session: AsyncSession, user_id: str) -> None:
    """The rows stay, so that their addresses are never handed out again."""
    await session.execute(
        update(Post)
        .where(_written_by(Post.user_id, user_id))
        .values(
            title=_REMOVED_TEXT,
            summary=_REMOVED_TEXT,
            body_markdown="",
            tags=[],
            tag_keys=[],
            language="zh",
            status=PostStatus.UNPUBLISHED,
            published_at=func.coalesce(Post.published_at, Post.created_at),
            user_id=REMOVED_OWNER,
        )
    )


async def remove_working_copies(session: AsyncSession, user_id: str) -> None:
    await session.execute(
        update(PostWorkingCopy)
        .where(_written_by(PostWorkingCopy.user_id, user_id))
        .values(
            slug="",
            title="",
            summary="",
            body_markdown="",
            tags=[],
            language="zh",
            deleted_at=func.coalesce(PostWorkingCopy.deleted_at, func.now()),
            user_id=REMOVED_OWNER,
        )
    )


async def remove_media(session: AsyncSession, user_id: str) -> None:
    """Unreadable from the commit on; the stored objects are moved later."""
    await session.execute(
        update(Media)
        .where(_written_by(Media.user_id, user_id))
        .values(deleted_at=func.coalesce(Media.deleted_at, func.now()), user_id=REMOVED_OWNER)
    )


async def list_handles(session: AsyncSession, user_id: str) -> Sequence[str]:
    query = select(AuthorProfile.handle).where(_written_by(AuthorProfile.user_id, user_id))
    return (await session.scalars(query)).all()


async def delete_profile(session: AsyncSession, user_id: str) -> None:
    await session.execute(delete(AuthorProfile).where(_written_by(AuthorProfile.user_id, user_id)))


async def delete_member(session: AsyncSession, user_id: str) -> None:
    await session.execute(delete(AuthorAccount).where(_written_by(AuthorAccount.user_id, user_id)))


async def retire_handle(session: AsyncSession, handle: str) -> None:
    await session.execute(insert(RetiredHandle).values(handle=handle).on_conflict_do_nothing())


async def is_handle_retired(session: AsyncSession, handle: str) -> bool:
    """Whether a writer who left had the address: whatever hands addresses out must refuse it."""
    query = select(RetiredHandle.handle).where(RetiredHandle.handle == handle)
    return await session.scalar(query) is not None

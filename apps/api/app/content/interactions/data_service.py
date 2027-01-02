"""What the blog keeps about one reader: handing it over, and erasing it."""

from __future__ import annotations

from datetime import UTC, datetime

from sqlalchemy.ext.asyncio import AsyncSession

from app.content.follows import repositories as follows
from app.content.interactions import repositories
from app.content.interactions.models import PostFavorite, PostLike
from app.content.interactions.schemas import (
    ExportedFavorite,
    ExportedFollow,
    ExportedLike,
    ReaderExport,
)
from app.core.errors import TooManyRequestsError
from app.core.quota import KeyedWindowCounter
from app.core.readers import begin_write, erase_reader_row, find_reader


def check_rate(user_id: str, now: datetime, rate: KeyedWindowCounter) -> None:
    if seconds := rate.take(user_id, now):
        raise TooManyRequestsError("Too many requests", seconds, extra={"code": "export_busy"})


async def export_reader(session: AsyncSession, user_id: str) -> ReaderExport:
    """Reads only; the nickname is the one kept here, not the token's (D33)."""
    reader = await find_reader(session, user_id)
    likes = await repositories.list_reactions(session, user_id, PostLike)
    favorites = await repositories.list_reactions(session, user_id, PostFavorite)
    followed = await follows.list_all(session, user_id)
    return ReaderExport(
        nickname=reader.nickname if reader else None,
        likes=[
            ExportedLike(slug=slug, title=title, liked_at=at.astimezone(UTC))
            for slug, title, at in likes
        ],
        favorites=[
            ExportedFavorite(slug=slug, title=title, favorited_at=at.astimezone(UTC))
            for slug, title, at in favorites
        ],
        follows=[
            ExportedFollow(name=name, handle=handle, followed_at=at.astimezone(UTC))
            for name, handle, at in followed
        ],
        comments=[],
        reports=[],
        blocked=reader is not None and reader.blocked_at is not None,
    )


async def erase_reader(session: AsyncSession, user_id: str, *, keep_block: bool) -> None:
    """Everything the tables of likes, favorites, follows and readers hold about the account; again
    is no error. The caller has the account's lock and commits (D46). `keep_block` is for a reader
    who erases it themselves, which must not lift a ban (D13)."""
    await repositories.erase_reactions(session, user_id)
    await follows.erase_follows(session, user_id)
    await erase_reader_row(session, user_id, keep_block=keep_block)


async def erase_own_data(session: AsyncSession, user_id: str) -> None:
    await begin_write(session, user_id)
    await erase_reader(session, user_id, keep_block=True)
    await session.commit()

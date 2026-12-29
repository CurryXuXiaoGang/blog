from __future__ import annotations

import uuid
from collections.abc import Sequence
from datetime import datetime

from sqlalchemy import exists, func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.content.media.models import Media
from app.content.models import Post, PostStatus


async def find(session: AsyncSession, media_id: uuid.UUID) -> Media | None:
    return await session.get(Media, media_id)


async def find_public(session: AsyncSession, media_id: uuid.UUID) -> Media | None:
    """The image, if it is not deleted and what readers see of some post refers to it."""
    referred_to = exists().where(
        Post.status == PostStatus.PUBLISHED,
        Post.body_markdown.contains(f"/media/{media_id.hex}"),
    )
    statement = select(Media).where(Media.id == media_id, Media.deleted_at.is_(None), referred_to)
    return (await session.execute(statement)).scalar_one_or_none()


async def find_in_use(session: AsyncSession, media_ids: set[uuid.UUID]) -> Sequence[Media]:
    """Those of `media_ids` that exist and are not deleted."""
    statement = select(Media).where(Media.id.in_(media_ids), Media.deleted_at.is_(None))
    return (await session.execute(statement)).scalars().all()


async def count_created_since(session: AsyncSession, since: datetime) -> int:
    """Deleted or not: each was an upload."""
    statement = select(func.count()).select_from(Media).where(Media.created_at >= since)
    return (await session.execute(statement)).scalar_one()


async def stored_bytes(session: AsyncSession, *, deleted_after: datetime) -> int:
    """Of the images in use and of those that can still be restored."""
    statement = select(func.coalesce(func.sum(Media.size_bytes), 0)).where(
        or_(Media.deleted_at.is_(None), Media.deleted_at >= deleted_after)
    )
    return (await session.execute(statement)).scalar_one()

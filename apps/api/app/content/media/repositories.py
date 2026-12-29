from __future__ import annotations

import uuid
from datetime import datetime

from sqlalchemy import func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.content.media.models import Media


async def find(session: AsyncSession, media_id: uuid.UUID) -> Media | None:
    return await session.get(Media, media_id)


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

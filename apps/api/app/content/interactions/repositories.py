from __future__ import annotations

import uuid

from sqlalchemy import func, select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.content.interactions.models import PostViewCount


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

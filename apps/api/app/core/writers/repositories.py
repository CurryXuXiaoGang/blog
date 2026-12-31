from __future__ import annotations

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.writers.models import AuthorAccount


async def is_listed(session: AsyncSession, user_id: str) -> bool:
    query = select(AuthorAccount.user_id).where(AuthorAccount.user_id == user_id)
    return await session.scalar(query) is not None

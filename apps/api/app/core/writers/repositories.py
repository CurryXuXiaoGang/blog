from __future__ import annotations

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.writers.models import AuthorAccount

# What stands where an account id stood once its writer left; never NULL, which is the site owner.
REMOVED_OWNER = "removed"  # on what was deleted
KEPT_OWNER = "departed"  # on what stays public without a name


async def is_listed(session: AsyncSession, user_id: str) -> bool:
    query = select(AuthorAccount.user_id).where(AuthorAccount.user_id == user_id)
    return await session.scalar(query) is not None


async def lock_member(session: AsyncSession, user_id: str, *, exclusive: bool = False) -> bool:
    """Lock the writer's row until the transaction ends; False when there is none.

    Writes share it, leaving takes it alone, so neither runs in the middle of the other.
    """
    query = (
        select(AuthorAccount.user_id)
        .where(AuthorAccount.user_id == user_id)
        .with_for_update(read=not exclusive)
    )
    return await session.scalar(query) is not None

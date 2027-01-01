from __future__ import annotations

import uuid

from sqlalchemy import Integer, func, literal, select
from sqlalchemy.ext.asyncio import AsyncSession

# the first key of the locks on image ids; any number will do that no other two-key lock uses
_MEDIA_ID_LOCKS = 1


async def lock_quota(session: AsyncSession, name: str) -> None:
    """Holds the named quota until the transaction ends, so that "count, then add" cannot be
    overtaken by another request."""
    await session.execute(select(func.pg_advisory_xact_lock(func.hashtext(f"quota:{name}"))))


async def lock_media_id(session: AsyncSession, media_id: uuid.UUID) -> None:
    """Holds an image id until the transaction ends. The client chooses the id, so these locks
    have a key space of their own (two 32-bit keys): no id can be made to hash onto a quota."""
    key = func.hashtext(media_id.hex)
    await session.execute(
        select(func.pg_advisory_xact_lock(literal(_MEDIA_ID_LOCKS, Integer), key))
    )

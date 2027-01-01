from __future__ import annotations

from sqlalchemy.ext.asyncio import AsyncSession

from app.core.errors import ForbiddenError
from app.core.readers import refuse_deleted
from app.core.writers.repositories import lock_member


async def hold_membership(session: AsyncSession, user_id: str | None) -> None:
    """What every write of an invited writer does first in its own transaction (design D7): hold
    the writer's row until the commit, so that leaving waits for the write, and a write that
    comes after it is refused. None is the site owner, who is never listed."""
    if user_id is not None and not await lock_member(session, user_id):
        await refuse_deleted(session, user_id)  # gone from the list because the account is gone
        raise ForbiddenError("该账号不能写作", extra={"code": "not_author"})

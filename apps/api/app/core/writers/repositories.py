from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime

from sqlalchemy import Integer, exists, func, literal, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.writers.models import AuthorAccount, WritingStop

# What stands where an account id stood once its writer left; never NULL, which is the site owner.
REMOVED_OWNER = "removed"  # on what was deleted
KEPT_OWNER = "departed"  # on what stays public without a name

# the first key of the locks on writers; any number will do that no other two-key lock uses
# (app.core.quota.repositories has the other)
_WRITER_LOCKS = 2


@dataclass(frozen=True)
class WriterRecord:
    """What is known of an account as a writer; both are empty for one that never started."""

    listed: bool
    stopped_at: datetime | None


async def find_writer(session: AsyncSession, user_id: str) -> WriterRecord:
    """In one statement, so that both are of the same moment."""
    listed = exists().where(AuthorAccount.user_id == user_id)
    stopped_at = select(WritingStop.stopped_at).where(WritingStop.user_id == user_id)
    row = (await session.execute(select(listed, stopped_at.scalar_subquery()))).one()
    return WriterRecord(listed=row[0], stopped_at=row[1])


async def lock_member(session: AsyncSession, user_id: str, *, exclusive: bool = False) -> bool:
    """Lock the writer's row until the transaction ends; False when there is none.

    Writes share it, leaving takes it alone, so neither runs in the middle of the other. In the
    order of asking: a row's shared lock is given past one who waits to have it alone, so a writer
    who never stops would keep leaving, or the deletion notice, waiting for good.
    """
    queue = func.pg_advisory_xact_lock if exclusive else func.pg_advisory_xact_lock_shared
    await session.execute(select(queue(literal(_WRITER_LOCKS, Integer), func.hashtext(user_id))))
    query = (
        select(AuthorAccount.user_id)
        .where(AuthorAccount.user_id == user_id)
        .with_for_update(read=not exclusive)
    )
    return await session.scalar(query) is not None

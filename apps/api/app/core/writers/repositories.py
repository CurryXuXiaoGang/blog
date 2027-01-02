from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime

from sqlalchemy import Integer, delete, exists, func, literal, select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.writers.models import AuthorAccount, WritingStop

# What stands where an account id stood once its writer left; never NULL, which is the site owner.
REMOVED_OWNER = "removed"  # on what was deleted
KEPT_OWNER = "departed"  # on what stays public without a name

# the first key of the locks on writers; any number will do that no other two-key lock uses
# (app.core.quota.repositories has the other)
_WRITER_LOCKS = 2
# and of the queue behind a stop
_STOP_LOCKS = 3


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


async def count_writers(session: AsyncSession) -> int:
    """How many accounts have started writing; the site owner is never one of them."""
    statement = select(func.count()).select_from(AuthorAccount)
    return (await session.execute(statement)).scalar_one()


async def add_writer(session: AsyncSession, user_id: str, guidelines_version: str) -> None:
    await session.execute(
        insert(AuthorAccount).values(user_id=user_id, guidelines_version=guidelines_version)
    )


async def find_stopped_account(session: AsyncSession, stopped_at: datetime) -> str | None:
    """Whose stop has this time; no two have the same."""
    return await session.scalar(
        select(WritingStop.user_id).where(WritingStop.stopped_at == stopped_at)
    )


async def add_stop(session: AsyncSession, user_id: str, stopped_at: datetime) -> None:
    await session.execute(insert(WritingStop).values(user_id=user_id, stopped_at=stopped_at))


async def delete_stop(session: AsyncSession, user_id: str, stopped_at: datetime) -> bool:
    """Whether this very stop was still there."""
    statement = delete(WritingStop).where(
        WritingStop.user_id == user_id, WritingStop.stopped_at == stopped_at
    )
    return await session.scalar(statement.returning(WritingStop.user_id)) is not None


async def forget_stop(session: AsyncSession, user_id: str) -> None:
    """For an account that is gone; nothing when it was not stopped."""
    await session.execute(delete(WritingStop).where(WritingStop.user_id == user_id))


async def lock_member(session: AsyncSession, user_id: str, *, exclusive: bool = False) -> bool:
    """Lock the writer's row until the transaction ends; False when there is none.

    Writes share it and leaving takes it alone, so neither runs in the middle of the other.
    In the order of asking: a row's shared lock is given past one who waits to have it alone, so a
    writer who never pauses would keep leaving, or the deletion notice, waiting for good.
    """
    queue = func.pg_advisory_xact_lock if exclusive else func.pg_advisory_xact_lock_shared
    await session.execute(select(queue(literal(_WRITER_LOCKS, Integer), func.hashtext(user_id))))
    query = (
        select(AuthorAccount.user_id)
        .where(AuthorAccount.user_id == user_id)
        .with_for_update(read=not exclusive)
    )
    return await session.scalar(query) is not None


async def lock_stops(session: AsyncSession, user_id: str, *, exclusive: bool = False) -> None:
    """Queue behind a stop of the account until the transaction ends. Writes share it and a stop
    takes it alone.

    Apart from the lock of the writer's row, so that who waits too long knows for what: for a stop
    here, for leaving or a deletion there. Taken after that one, by whoever takes both.
    """
    queue = func.pg_advisory_xact_lock if exclusive else func.pg_advisory_xact_lock_shared
    await session.execute(select(queue(literal(_STOP_LOCKS, Integer), func.hashtext(user_id))))

from __future__ import annotations

from datetime import datetime, timedelta

from sqlalchemy import delete, select, update
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.readers.models import DeletedAccount, Reader


async def find_reader(session: AsyncSession, user_id: str) -> Reader | None:
    statement = select(Reader).where(Reader.user_id == user_id)
    # what the database holds now, also for a row this session has read before
    result = await session.execute(statement, execution_options={"populate_existing": True})
    return result.scalar_one_or_none()


async def add_reader(session: AsyncSession, user_id: str) -> None:
    """Nothing when there is one: of requests arriving together, one adds the row and the others
    wait for it."""
    statement = insert(Reader).values(user_id=user_id)
    await session.execute(statement.on_conflict_do_nothing(index_elements=[Reader.user_id]))


async def update_nickname(
    session: AsyncSession, user_id: str, nickname: str | None, nickname_rev: int
) -> None:
    """Unless a later change of the nickname is already kept."""
    await session.execute(
        update(Reader)
        .where(Reader.user_id == user_id, Reader.nickname_rev <= nickname_rev)
        # naming updated_at keeps its onupdate from recording when the account last did something
        .values(nickname=nickname, nickname_rev=nickname_rev, updated_at=Reader.updated_at)
        .execution_options(synchronize_session=False)
    )


async def erase_reader_row(session: AsyncSession, user_id: str, *, keep_block: bool) -> None:
    """With `keep_block`, an account barred from commenting keeps its row, with nothing in it but
    that. Under the account's lock, as every write."""
    erased = delete(Reader).where(Reader.user_id == user_id)
    if keep_block:
        erased = erased.where(Reader.blocked_at.is_(None))
        await session.execute(
            update(Reader)
            .where(Reader.user_id == user_id, Reader.blocked_at.is_not(None))
            .values(nickname=None, nickname_rev=0, trusted=False, updated_at=Reader.updated_at)
            .execution_options(synchronize_session=False)
        )
    await session.execute(erased.execution_options(synchronize_session=False))


async def is_deleted(session: AsyncSession, user_id: str) -> bool:
    statement = select(DeletedAccount.user_id).where(DeletedAccount.user_id == user_id)
    return (await session.execute(statement)).first() is not None


async def add_deleted_account(session: AsyncSession, user_id: str) -> None:
    """Nothing when it is marked already: the marker keeps its time, and no error names the
    account."""
    statement = insert(DeletedAccount).values(user_id=user_id)
    await session.execute(statement.on_conflict_do_nothing(index_elements=[DeletedAccount.user_id]))


async def purge_deleted_accounts(session: AsyncSession, now: datetime) -> int:
    """Removes the markers older than a day, when no token of the account is good any more; how
    many there were (D37)."""
    old = delete(DeletedAccount).where(DeletedAccount.created_at < now - timedelta(days=1))
    result = await session.execute(old.returning(DeletedAccount.created_at))
    return len(result.all())

from __future__ import annotations

from sqlalchemy import select, update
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
        .values(nickname=nickname, nickname_rev=nickname_rev)
        .execution_options(synchronize_session=False)
    )


async def is_deleted(session: AsyncSession, user_id: str) -> bool:
    statement = select(DeletedAccount.user_id).where(DeletedAccount.user_id == user_id)
    return (await session.execute(statement)).first() is not None

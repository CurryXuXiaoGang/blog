"""What the blog does about readers whose account was deleted. No switch turns it off (D31)."""

from __future__ import annotations

import logging
from asyncio import sleep
from collections.abc import Callable
from datetime import datetime

from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.content.interactions.data_service import erase_reader
from app.core.readers import (
    add_deleted_account,
    find_reader,
    lock_account,
    purge_deleted_accounts,
)

logger = logging.getLogger(__name__)


async def erase_deleted_account(session: AsyncSession, account_id: str) -> None:
    """An `AccountCleanup`: removes all the reader's data, a ban included, and marks the account,
    so that a token it still holds writes nothing more. A write under way is waited for (D46)."""
    await lock_account(session, account_id)
    reader = await find_reader(session, account_id)
    await erase_reader(session, account_id, keep_block=False)
    if reader:
        # the row's own id, which names nobody once the row is gone; never the account's (D20)
        logger.info("reader: id=%s action=account_deleted", reader.id)
    await add_deleted_account(session, account_id)


async def run_cleanup(
    sessions: async_sessionmaker[AsyncSession], clock: Callable[[], datetime]
) -> None:
    """At once and then every day, removes the markers no longer needed; until cancelled. No error
    of a pass ends it (D37)."""
    while True:
        try:
            async with sessions() as session:
                await purge_deleted_accounts(session, clock())
                await session.commit()
        except Exception as error:
            # the type alone: a message could name an account
            logger.error("deleted accounts: purge failed error=%s", type(error).__name__)
        await sleep(86400)

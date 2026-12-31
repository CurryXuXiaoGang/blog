"""Force concurrent writes of working copies to really overlap."""

from __future__ import annotations

import asyncio
from collections.abc import Awaitable
from typing import Any

import pytest
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession


async def overlapped(
    session: AsyncSession, *requests: Awaitable[Any], table: str = "post_working_copies"
) -> list[Any]:
    """Run the requests so that every one is under way before any of them can finish.

    Each starts once the one before it is waiting, so the first is ahead of the second.
    """
    # plain reads and row locks pass this lock while updates of the table queue behind it,
    # so nothing commits until each request waits on the lock or on an earlier request
    await session.execute(text(f"LOCK TABLE {table} IN SHARE MODE"))
    waiting = text("SELECT count(*) FROM pg_locks WHERE NOT granted")
    tasks: list[asyncio.Future[Any]] = []
    for request in requests:
        tasks.append(asyncio.ensure_future(request))
        for _ in range(1000):  # about ten seconds
            if (await session.execute(waiting)).scalar_one() == len(tasks):
                break
            await asyncio.sleep(0.01)
        else:
            for task in tasks:
                task.cancel()
            await session.rollback()
            await asyncio.gather(*tasks, return_exceptions=True)
            pytest.fail("the requests never waited together")
    await session.commit()
    return list(await asyncio.gather(*tasks))

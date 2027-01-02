"""Force concurrent writes of working copies to really overlap."""

from __future__ import annotations

import asyncio
from collections.abc import Awaitable, Sequence
from typing import Any

import pytest
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

# far more than requests need once the lock is gone, even on a busy machine
_LONGEST_SECONDS = 30


_COMMIT_KEY = 580058  # of an advisory lock that nothing else takes


async def overlapped_at_commit(
    session: AsyncSession, *requests: Awaitable[Any], table: str
) -> list[Any]:
    """`overlapped`, with whatever adds or deletes a row of the table held at its very commit: all
    of its statements ran, and nobody else sees any of it yet."""
    await session.execute(
        text(
            "CREATE FUNCTION hold_commit() RETURNS trigger LANGUAGE plpgsql AS "
            f"$$ BEGIN PERFORM pg_advisory_xact_lock_shared({_COMMIT_KEY}); RETURN NULL; END $$"
        )
    )
    await session.execute(
        text(
            f"CREATE CONSTRAINT TRIGGER hold_commit AFTER INSERT OR DELETE ON {table} "
            "DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION hold_commit()"
        )
    )
    await session.commit()
    try:
        return await _overlapped(session, requests, f"SELECT pg_advisory_xact_lock({_COMMIT_KEY})")
    finally:
        await session.rollback()
        await session.execute(text("DROP FUNCTION hold_commit() CASCADE"))
        await session.commit()


async def overlapped(
    session: AsyncSession,
    *requests: Awaitable[Any],
    table: str = "post_working_copies",
    mode: str = "SHARE",
) -> list[Any]:
    """Run the requests so that every one is under way before any of them can finish.

    Each starts once the one before it is waiting, so the first is ahead of the second. Requests
    that then wait for each other fail the test: the database ends only the circles of locks it
    can see, not one that closes outside it. `mode` is ACCESS EXCLUSIVE to hold plain reads too.
    """
    # writes of the table queue behind this lock, so nothing commits until each request waits on it
    # or on an earlier request; plain reads and row locks pass SHARE, not ACCESS EXCLUSIVE
    return await _overlapped(session, requests, f"LOCK TABLE {table} IN {mode} MODE")


async def _overlapped(
    session: AsyncSession, requests: Sequence[Awaitable[Any]], hold: str
) -> list[Any]:
    await session.execute(text(hold))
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
    try:
        async with asyncio.timeout(_LONGEST_SECONDS) as limit:
            return list(await asyncio.gather(*tasks))  # running out of time cancels them
    except TimeoutError:
        if not limit.expired():
            raise  # a request's own
    pytest.fail(f"the requests wait for each other: not done after {_LONGEST_SECONDS} seconds")

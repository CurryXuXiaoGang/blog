from __future__ import annotations

from datetime import datetime, timedelta

from sqlalchemy.ext.asyncio import AsyncSession

from app.core.errors import ForbiddenError
from app.core.quota import lock_quota
from app.core.readers import lock_account, refuse_deleted
from app.core.writers import repositories
from app.core.writers.repositories import find_writer, lock_member


def writing_stopped(stopped_at: datetime, *, listed: bool) -> ForbiddenError:
    """What a stopped account is told: since when, and whether it can still leave."""
    return ForbiddenError(
        "你的写作已被站长停掉",
        extra={
            "code": "writing_stopped",
            "params": {"stoppedAt": int(stopped_at.timestamp()), "canLeave": int(listed)},
        },
    )


async def hold_membership(
    session: AsyncSession, user_id: str | None, *, by_owner: bool = False
) -> None:
    """What every write of a writer does first in its own transaction (design D7): hold the
    writer's row until the commit, so that leaving or a stop waits for the write, and a write that
    comes after it is refused. None is the site owner, who is never listed.

    `by_owner` is for what the site owner decides about the writer's posts: a stop does not keep
    what was handed in before it from being decided (add-open-writing D13)."""
    if user_id is None:
        return
    if not await lock_member(session, user_id):
        await refuse_deleted(session, user_id)  # gone from the list because the account is gone
        stopped_at = (await find_writer(session, user_id)).stopped_at
        if stopped_at is not None:  # stopped, and then left
            raise writing_stopped(stopped_at, listed=False)
        raise ForbiddenError("该账号不能写作", extra={"code": "not_author"})
    if by_owner:
        return
    # only now that the row is held: a stop that the guard came too early for is seen here
    stopped_at = (await find_writer(session, user_id)).stopped_at
    if stopped_at is not None:
        raise writing_stopped(stopped_at, listed=True)


async def stop_writing(session: AsyncSession, user_id: str, now: datetime) -> datetime | None:
    """Keep a writer from writing until `resume_writing`; since when, which for one stopped
    already is the time of that stop. None, with nothing written, when the account is not listed.
    Does not commit.

    The time names the stop, so it is in whole seconds and nobody else's (design D5)."""
    # before the row, as everything that adds or removes what is kept of a writer (design D8)
    await lock_account(session, user_id)
    if not await lock_member(session, user_id, exclusive=True):
        return None
    earlier = (await find_writer(session, user_id)).stopped_at
    if earlier is not None:
        return earlier
    # held until the commit, so that two stops cannot both take the same second
    await lock_quota(session, "writing-stops")
    stopped_at = now.replace(microsecond=0)
    while await repositories.find_stopped_account(session, stopped_at) is not None:
        stopped_at += timedelta(seconds=1)
    await repositories.add_stop(session, user_id, stopped_at)
    return stopped_at


async def resume_writing(session: AsyncSession, stopped_at: datetime) -> bool:
    """Let back the account stopped at this very time; False when there is none. Nothing of the
    stop is kept. Does not commit."""
    user_id = await repositories.find_stopped_account(session, stopped_at)
    if user_id is None:
        return False
    await lock_account(session, user_id)
    # both, as the stop may have gone or been made anew while this waited
    return await repositories.delete_stop(session, user_id, stopped_at)

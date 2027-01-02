"""What happens here when the login service says an account was deleted."""

from __future__ import annotations

from collections.abc import Awaitable, Callable, Sequence

from sqlalchemy.ext.asyncio import AsyncSession

from app.core.quota import lock_quota

# removes what is kept about one account; it must not commit, and may run again for the same one
AccountCleanup = Callable[[AsyncSession, str], Awaitable[None]]


async def run_account_cleanups(
    session: AsyncSession, account_id: str, cleanups: Sequence[AccountCleanup]
) -> None:
    """All of them or none: an error leaves the session uncommitted, and the notice is resent."""
    # one account at a time: each of two authors who follow each other would delete its own follow
    # and then wait for the other's, which goes with its profile (add-author-follows D29)
    await lock_quota(session, "account-deletions")
    for cleanup in cleanups:
        await cleanup(session, account_id)
    await session.commit()

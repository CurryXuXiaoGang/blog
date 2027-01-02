"""What happens here when the login service says an account was deleted."""

from __future__ import annotations

from collections.abc import Awaitable, Callable, Sequence

from sqlalchemy.ext.asyncio import AsyncSession

# removes what is kept about one account; it must not commit, and may run again for the same one
AccountCleanup = Callable[[AsyncSession, str], Awaitable[None]]


async def run_account_cleanups(
    session: AsyncSession, account_id: str, cleanups: Sequence[AccountCleanup]
) -> None:
    """All of them or none: an error leaves the session uncommitted, and the notice is resent."""
    for cleanup in cleanups:
        await cleanup(session, account_id)
    await session.commit()

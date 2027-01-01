"""What happens to a writer's reviews when the account is deleted."""

from __future__ import annotations

from sqlalchemy.ext.asyncio import AsyncSession

from app.content.review.repositories import delete_reviews_of
from app.core.readers import lock_account


async def erase_reviews(session: AsyncSession, account_id: str) -> None:
    """An `AccountCleanup`: removes every review of the writer, waiting or returned, so that
    nothing is left to approve once the account's marker is purged (design D15). A submission under
    way is waited for, and one that comes later finds the marker."""
    await lock_account(session, account_id)
    await delete_reviews_of(session, account_id)

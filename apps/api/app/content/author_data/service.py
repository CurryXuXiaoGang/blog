"""An author takes their content with them or away (design D2, D2b)."""

from __future__ import annotations

from sqlalchemy.ext.asyncio import AsyncSession

from app.content.author_data import repositories
from app.core.account_events import AccountCleanup
from app.core.errors import ConflictError
from app.core.writers import KEPT_OWNER, REMOVED_OWNER, lock_member


async def remove_author(session: AsyncSession, user_id: str, *, keep_published: bool) -> None:
    """Remove what one account wrote, and its id with it. Does not commit; may run again.

    ValueError for an empty id or a marker: the first would be read as nobody's (the site owner),
    the others would reach what authors who already left have left behind.
    """
    if not user_id or user_id in (REMOVED_OWNER, KEPT_OWNER):
        raise ValueError("not an account id")
    if keep_published:
        # before anything is written: what was to be kept must never be deleted instead
        raise NotImplementedError("keeping published posts is not built yet")
    # first, so that the writes this account has under way finish before anything is removed
    await lock_member(session, user_id, exclusive=True)
    await repositories.remove_posts(session, user_id)
    await repositories.remove_working_copies(session, user_id)
    await repositories.remove_media(session, user_id)
    for handle in await repositories.list_handles(session, user_id):
        await repositories.retire_handle(session, handle)
    await repositories.delete_profile(session, user_id)
    await repositories.delete_member(session, user_id)


async def leave(session: AsyncSession, owner_id: str | None, *, keep_published: bool) -> None:
    """All of it or none: an error leaves the session uncommitted."""
    if owner_id is None:
        raise ConflictError("站长不能退出写作", extra={"code": "owner_cannot_leave"})
    await remove_author(session, owner_id, keep_published=keep_published)
    await session.commit()


def account_cleanup(owner_id: str | None) -> AccountCleanup:
    """What a deleted account's notice runs: all its content goes, as if it left and kept nothing.

    The owner's account, and an id that is no account id, are answered as done with nothing
    touched: the notice must not be refused, and the owner's content has no account id at all.
    """

    async def cleanup(session: AsyncSession, account_id: str) -> None:
        if not account_id or account_id in (REMOVED_OWNER, KEPT_OWNER, owner_id):
            return
        await remove_author(session, account_id, keep_published=False)

    return cleanup

"""An author takes their content with them or away (design D2, D2b)."""

from __future__ import annotations

import logging
from asyncio import sleep
from collections.abc import AsyncGenerator, Callable
from datetime import datetime, timedelta

from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.content.author_data import export, repositories
from app.content.author_data.schemas import MyData
from app.content.authors.repositories import has_been_published
from app.content.media.models import Media
from app.content.media.service import RECOVERY, object_key, trash_key
from app.content.review.repositories import delete_reviews_of
from app.core.account_events import AccountCleanup
from app.core.errors import ConflictError, ForbiddenError, TooManyRequestsError
from app.core.quota import ByteBudget, KeyedWindowCounter, day_start
from app.core.readers import refuse_deleted
from app.core.storage import ObjectStorage, StorageUnavailable
from app.core.writers import KEPT_OWNER, REMOVED_OWNER, lock_member

logger = logging.getLogger(__name__)

_SWEEP_SECONDS = 3600


async def remove_author(session: AsyncSession, user_id: str, *, keep_published: bool) -> None:
    """Remove what one account wrote, and its id with it. Does not commit; may run again.

    ValueError for an empty id or a marker: the first would be read as nobody's (the site owner),
    the others would reach what authors who already left have left behind.
    """
    if not user_id or user_id in (REMOVED_OWNER, KEPT_OWNER):
        raise ValueError("not an account id")
    # first, so that the writes this account has under way finish before anything is removed
    await lock_member(session, user_id, exclusive=True)
    # by hand: the working copies they refer to stay as rows, so nothing would cascade
    await delete_reviews_of(session, user_id)
    # asked before the posts change owner
    seen_by_readers = await has_been_published(session, user_id)
    if keep_published:
        await repositories.keep_published(session, user_id)
    await repositories.remove_posts(session, user_id)
    await repositories.remove_working_copies(session, user_id)
    await repositories.remove_media(session, user_id)
    if seen_by_readers:  # an address nobody ever saw is simply free again
        for handle in await repositories.list_handles(session, user_id):
            await repositories.retire_handle(session, handle)
    await repositories.delete_profile(session, user_id)
    await repositories.delete_member(session, user_id)


async def leave(session: AsyncSession, owner_id: str | None, *, keep_published: bool) -> None:
    """All of it or none: an error leaves the session uncommitted."""
    if owner_id is None:
        raise ConflictError("站长不能退出写作", extra={"code": "owner_cannot_leave"})
    # no row may mean a deletion notice went first. Exclusive at once: going up from a shared
    # lock would deadlock two leaves
    if not await lock_member(session, owner_id, exclusive=True):
        await refuse_deleted(session, owner_id)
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


def _export_key(owner_id: str | None) -> str:
    """Whose exports are counted; no account id is empty, so the owner has a key of its own."""
    return owner_id or ""


def _refuse_marker(owner_id: str | None) -> None:
    """An account id equal to a marker would read what authors who left have left behind."""
    if owner_id in (REMOVED_OWNER, KEPT_OWNER):
        raise ForbiddenError("该账号不能写作", extra={"code": "not_author"})


def _export_limit(wait: int) -> TooManyRequestsError:
    return TooManyRequestsError("24 小时内最多导出 3 次", wait, extra={"code": "export_limit"})


async def my_data(
    session: AsyncSession,
    storage: ObjectStorage,
    counts: KeyedWindowCounter,
    now: datetime,
    owner_id: str | None,
) -> MyData:
    """What the page asks before it offers the download, which the browser opens by itself."""
    _refuse_marker(owner_id)
    images = await repositories.export_media(session, owner_id)
    await session.close()  # no connection is held while the storage answers
    available = True
    if images:
        try:
            available = await storage.exists(object_key(images[0]))
        except StorageUnavailable:
            available = False
    return MyData(
        is_owner=owner_id is None,
        retry_after_seconds=counts.wait(_export_key(owner_id), now),
        images_available=available,
    )


async def export_content(
    session: AsyncSession,
    storage: ObjectStorage,
    memory: ByteBudget,
    counts: KeyedWindowCounter,
    now: datetime,
    owner_id: str | None,
) -> AsyncGenerator[bytes]:
    """The writer's own content as a ZIP. Everything that can refuse does so here, before the
    first byte; only an export that starts is counted."""
    _refuse_marker(owner_id)
    key = _export_key(owner_id)
    if wait := counts.wait(key, now):
        raise _export_limit(wait)
    texts = export.documents(
        await repositories.export_posts(session, owner_id),
        await repositories.export_working_copies(session, owner_id),
        await repositories.export_profile(session, owner_id),
    )
    images = await repositories.export_media(session, owner_id)
    await session.close()  # a slow download must not keep a connection
    if images:
        async with export.image_bytes(storage, memory, images[0]):
            pass
    if wait := counts.take(key, now):  # others of this account may have started meanwhile
        raise _export_limit(wait)
    return export.zip_stream(texts, images, storage, memory, now)


async def _move_away(storage: ObjectStorage, media: Media, now: datetime) -> bool:
    """Whether the original is gone. It is deleted only once there is a copy in the trash, or
    there can be none any more; StorageUnavailable propagates."""
    original, trash = object_key(media), trash_key(media)
    # "no source" can also be "access denied", which must not cost the only object
    if not await storage.copy(original, trash) and not (
        await storage.exists(trash)
        # deleted long ago: the bucket has emptied the trash of it. A day more, as leaving
        # writes the start of the day, up to a day before the deletion itself
        or (media.deleted_at is not None and media.deleted_at < now - RECOVERY - timedelta(days=1))
    ):
        logger.error("image object not moved: %s", original)
        return False
    await storage.delete(original)
    return True


async def sweep_removed_media(
    sessions: async_sessionmaker[AsyncSession], storage: ObjectStorage, now: datetime
) -> None:
    """Move the objects of removed images to the trash (design D3). What fails stays for the next
    pass; may run again, and next to itself."""
    async with sessions() as session:
        pending = await repositories.list_unmoved_media(session)
    # no connection is held while the storage is slow
    for media in pending:
        # one image that fails must not stop those after it
        try:
            if await _move_away(storage, media, now):
                async with sessions() as session:
                    await repositories.record_object_removed(session, media.id, day_start(now))
                    await session.commit()
        except StorageUnavailable:
            continue  # already logged by the storage
        except Exception as error:
            logger.error("removed images: image not moved error=%s", type(error).__name__)


async def sweep_once(
    sessions: async_sessionmaker[AsyncSession],
    storage: ObjectStorage,
    clock: Callable[[], datetime],
) -> None:
    """One pass that no error gets out of."""
    try:
        await sweep_removed_media(sessions, storage, clock())
    except Exception as error:
        logger.error("removed images: pass failed error=%s", type(error).__name__)


async def run_sweep(
    sessions: async_sessionmaker[AsyncSession],
    storage: ObjectStorage,
    clock: Callable[[], datetime],
) -> None:
    """A pass at once and one every hour, until cancelled."""
    while True:
        await sweep_once(sessions, storage, clock)
        await sleep(_SWEEP_SECONDS)

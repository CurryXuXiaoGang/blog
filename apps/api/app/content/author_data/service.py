"""An author takes their content with them or away (design D2, D2b)."""

from __future__ import annotations

import logging
from asyncio import sleep
from collections.abc import AsyncGenerator, Callable, Sequence
from dataclasses import dataclass
from datetime import datetime, timedelta

from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.content.author_data import export, repositories
from app.content.author_data.downloads import ExportCounts
from app.content.author_data.schemas import MyData
from app.content.authors.repositories import has_been_published
from app.content.follows import repositories as follows
from app.content.media.models import Media
from app.content.media.service import RECOVERY, object_key, trash_key
from app.content.review.repositories import delete_reviews_of
from app.core.account_events import AccountCleanup
from app.core.errors import (
    ConflictError,
    DomainError,
    ForbiddenError,
    TooManyRequestsError,
)
from app.core.quota import ByteBudget, day_start
from app.core.readers import begin_write, lock_account
from app.core.storage import ObjectStorage, StorageUnavailable
from app.core.writers import KEPT_OWNER, REMOVED_OWNER, find_writer, forget_stop, lock_member

logger = logging.getLogger(__name__)

_SWEEP_SECONDS = 3600


async def remove_author(
    session: AsyncSession, user_id: str, *, keep_published: bool, with_follows: bool = False
) -> None:
    """Remove what one account wrote, and its id with it. Does not commit; may run again.

    With `with_follows`, whom the account follows goes too, for one whose profile is removed.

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
    # only here, right before the profile goes: locking it earlier would hold it while waiting for
    # reviews, posts and images, an order other writes of an author do not share
    if profile_id := await repositories.lock_profile(session, user_id):
        # a statement of its own, so that it sees a follow committed while the lock was awaited
        await follows.erase_followers(
            session, profile_id, and_follows_of=user_id if with_follows else None
        )
    await repositories.delete_profile(session, user_id)
    await repositories.delete_member(session, user_id)


async def leave(session: AsyncSession, owner_id: str | None, *, keep_published: bool) -> None:
    """All of it or none: an error leaves the session uncommitted."""
    if owner_id is None:
        raise ConflictError("站长不能退出写作", extra={"code": "owner_cannot_leave"})
    # the account before its row in the list, as starting, a stop and the deletion notice do, so
    # that they come one after another (add-open-writing D8); a notice may have gone first
    await begin_write(session, owner_id)
    await remove_author(session, owner_id, keep_published=keep_published)
    await session.commit()


def account_cleanup(owner_id: str | None) -> AccountCleanup:
    """What a deleted account's notice runs: all its content goes, as if it left and kept nothing,
    and so does the record of a stop.

    The owner's account, and an id that is no account id, are answered as done with nothing
    touched: the notice must not be refused, and the owner's content has no account id at all.
    """

    async def cleanup(session: AsyncSession, account_id: str) -> None:
        if not account_id or account_id in (REMOVED_OWNER, KEPT_OWNER, owner_id):
            return
        # by itself, whatever ran before: the row of an account that is just starting cannot be
        # seen yet, let alone locked (add-open-writing D8)
        await lock_account(session, account_id)
        await remove_author(session, account_id, keep_published=False, with_follows=True)
        await forget_stop(session, account_id)  # leaving keeps it

    return cleanup


def _export_key(owner_id: str | None) -> str:
    """Whose exports are counted; no account id is empty, so the owner has a key of its own."""
    return owner_id or ""


def _refuse_marker(owner_id: str | None) -> None:
    """An account id equal to a marker would read what authors who left have left behind."""
    if owner_id in (REMOVED_OWNER, KEPT_OWNER):
        raise ForbiddenError("该账号不能写作", extra={"code": "not_author"})


def _export_limit(wait: int, *, spent: bool) -> TooManyRequestsError:
    if spent:
        return TooManyRequestsError(
            "这份导出已被请求 30 次，24 小时内的 3 次导出也已用完",
            wait,
            extra={"code": "export_spent"},
        )
    return TooManyRequestsError("24 小时内最多导出 3 次", wait, extra={"code": "export_limit"})


class _RangeRefused(DomainError):
    status_code = 416

    def __init__(self, length: int) -> None:
        super().__init__(
            "请求的范围超出文件大小",
            headers={"Content-Range": f"bytes */{length}"},
            extra={"code": "range_not_satisfiable"},
        )


async def _content(
    session: AsyncSession, owner_id: str | None
) -> tuple[list[export.Document], Sequence[Media]]:
    texts = export.documents(
        await repositories.export_posts(session, owner_id),
        await repositories.export_working_copies(session, owner_id),
        await repositories.export_profile(session, owner_id)
        | await repositories.export_membership(session, owner_id),
        await repositories.export_reviews(session, owner_id),
    )
    return texts, await repositories.export_media(session, owner_id)


async def my_data(
    session: AsyncSession,
    storage: ObjectStorage,
    counts: ExportCounts,
    now: datetime,
    owner_id: str | None,
    *,
    open_writing: bool,
) -> MyData:
    """What the page asks before it offers the download, which the browser opens by itself."""
    _refuse_marker(owner_id)
    # the site owner is never stopped, and has no account id to ask by
    stopped_at = None if owner_id is None else (await find_writer(session, owner_id)).stopped_at
    key = _export_key(owner_id)
    wait = counts.wait(key, now)
    spent = False
    # with nothing left and nothing open, what the content is makes no difference
    if wait and counts.open(key, now):
        texts, images = await _content(session, owner_id)
        digest = export.digest(texts, images)
        # used up, but the last one may still be had again: the page must not say otherwise
        if counts.held(key, digest, now):
            wait = 0
        else:
            spent = counts.spent(key, digest, now)
    else:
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
        retry_after_seconds=wait,
        images_available=available,
        download_spent=spent,
        stopped_at=stopped_at,
        open_writing=open_writing,
    )


@dataclass(frozen=True)
class Export:
    etag: str
    length: int | None  # of the whole archive
    ranged: bool  # whether parts of it are given
    span: tuple[int, int] | None  # the first and last byte `stream` holds, when not all of them
    stream: AsyncGenerator[bytes]


async def export_content(
    session: AsyncSession,
    storage: ObjectStorage,
    memory: ByteBudget,
    counts: ExportCounts,
    clock: Callable[[], datetime],
    owner_id: str | None,
    *,
    size_only: bool,
    range_header: str | None,
    if_range: str | None,
) -> Export:
    """The writer's own content as a ZIP. Everything that can refuse does so here, before the
    first byte; only an export that starts is counted, once however often it is asked for."""
    _refuse_marker(owner_id)
    key = _export_key(owner_id)
    now = clock()
    # refused before anything is read: with nothing open, no content could be had again
    if (wait := counts.wait(key, now)) and not counts.open(key, now):
        raise _export_limit(wait, spent=False)
    texts, images = await _content(session, owner_id)
    await session.close()  # a slow download must not keep a connection
    digest = export.digest(texts, images)
    now = clock()
    if counts.held(key, digest, now) is None and (wait := counts.wait(key, now)):
        raise _export_limit(wait, spent=counts.spent(key, digest, now))
    if images and size_only:
        # no bytes are wanted, so none are read
        if not await storage.exists(object_key(images[0])):
            raise StorageUnavailable
    elif images:
        async with export.image_bytes(storage, memory, images[0]):
            pass
    # read after the waits, and nothing is awaited from here on: requests that came together
    # find the one the first of them opened
    now = clock()
    at = counts.held(key, digest, now) or now
    etag = f'"{digest[:32]}-{int(at.timestamp())}"'
    length = export.length(texts, images)
    ranged = export.ranged(length)
    span = None
    # a range of another version would be spliced onto what the caller already has
    if not size_only and length is not None and ranged and if_range in (None, etag):
        try:
            span = export.byte_range(range_header, length)
        except export.RangeNotSatisfiable:
            raise _RangeRefused(length) from None
    claimed = counts.claim(key, digest, now, spend=not size_only)
    if isinstance(claimed, int):  # others of this account may have started meanwhile
        raise _export_limit(claimed, spent=counts.spent(key, digest, now))
    stream = export.zip_stream(texts, images, storage, memory, claimed)
    if span:
        stream = export.part_of(stream, *span)
    return Export(etag, length, ranged, span, stream)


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

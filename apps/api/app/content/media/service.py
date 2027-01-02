"""Keeping uploaded images and serving them, within the limits (design D3, D8, D12)."""

from __future__ import annotations

import asyncio
import hashlib
import html
import logging
import re
import uuid
from collections import OrderedDict
from collections.abc import Callable, Mapping, Sequence
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from functools import partial
from typing import cast

from sqlalchemy.ext.asyncio import AsyncSession

from app.content.media import repositories
from app.content.media.models import Media
from app.content.media.schemas import (
    AdminMedia,
    AdminMediaItem,
    AdminMediaPage,
    AdminMediaPost,
    MediaUsage,
)
from app.content.media.shown_images import cover_candidates as cover_candidates
from app.content.media.thumbnails import (
    MAX_THUMBNAIL_BYTES,
    ThumbnailFailed,
    Thumbnails,
    gets_thumbnail,
)
from app.content.models import Language
from app.core.errors import (
    ConflictError,
    GoneError,
    NotFoundError,
    PayloadTooLargeError,
    TooManyRequestsError,
)
from app.core.images import clean_image
from app.core.quota import (
    ByteBudget,
    DailyByteCounter,
    day_start,
    lock_media_id,
    lock_quota,
    seconds_to_next_day,
)
from app.core.quota.limits import GUEST_IMAGE_BYTES, limits_for
from app.core.storage import ObjectStorage, StorageUnavailable
from app.core.writers import hold_membership, lock_member

MAX_FILE_BYTES = 5 * 1024 * 1024
# how long a deleted image can be restored, and so still takes up room
RECOVERY = timedelta(days=30)
_CONTENT_TYPES = {"jpg": "image/jpeg", "png": "image/png", "webp": "image/webp", "gif": "image/gif"}
# The relative address only: preceded by part of a host or of a longer path, it is someone else's.
# Any size and extension, so that an address that will not be served is seen too.
_LOCAL_IMAGE = re.compile(
    r"(?<![A-Za-z0-9._-])/media/([0-9A-Fa-f]{32})-[0-9]+x[0-9]+(?:\.[A-Za-z0-9]+)+"
)
# Wherever `repositories.reference` would find an id, and nowhere else: readers get an image as soon
# as a public text contains that, however it is written (design D5).
_MENTIONED_IMAGE = re.compile(r"/media/([0-9a-f]{32})")
# the name in a public address, as far as the id in it; the rest is compared with the stored image
_PUBLIC_NAME = re.compile(r"([0-9a-f]{32})-")
_THUMBNAIL_NAME = re.compile(r"([0-9a-f]{32})-thumb\.jpg")

# an image written in Markdown or as a tag, to read its alternative text
_MARKDOWN_IMAGE = r"!\[((?:\\.|[^\[\]\\]|\[(?:\\.|[^\[\]\\])*\])*)\]\(\s*<?"
_IMG_TAG = re.compile(r"""<img\b(?:"[^"]*"|'[^']*'|[^<>"'])*>""", re.IGNORECASE)
_ALT_ATTRIBUTE = re.compile(r"""\salt\s*=\s*(?:"([^"]*)"|'([^']*)')""", re.IGNORECASE)
_MARKDOWN_ESCAPE = re.compile(r"\\([!-/:-@\[-`{-~])")

# its own, so that bucket reads, which fill the default threads, never hold up a list
_COVER_SCAN = ThreadPoolExecutor(max_workers=1, thread_name_prefix="cover-scan")
# what was found in the latest texts, by their digest; only that one thread touches it
_scanned: OrderedDict[bytes, list[tuple[str, uuid.UUID]]] = OrderedDict()
_MAX_SCANNED = 1000

logger = logging.getLogger(__name__)


def media_url(media: Media) -> str:
    """Relative, and fixed for good: posts keep it in their text."""
    return f"/media/{media.id.hex}-{media.width}x{media.height}.{media.ext}"


def size_text(size: int) -> str:
    """Rounded down, so that an amount under a limit never reads as the limit."""
    if size < 1024**3:
        return f"{size // 1024**2} MB"
    hundredths = size * 100 // 1024**3
    return f"{hundredths // 100}.{hundredths % 100:02d} GB"


def _limit_text(limit: int) -> str:
    """A limit is a round number: whole GB as "2 GB", anything else in MB (design D11)."""
    return f"{limit // 1024**3} GB" if limit % 1024**3 == 0 else f"{limit // 1024**2} MB"


def _storage_full(total_bytes: int, limit: int) -> ConflictError:
    return ConflictError(
        f"图片已用 {size_text(total_bytes)}（上限 {_limit_text(limit)}）。"
        "删掉不用的图片，30 天后腾出空间",
        extra={"code": "storage_full", "params": {"usedBytes": total_bytes, "limitBytes": limit}},
    )


def local_media_addresses(body: str) -> dict[str, uuid.UUID]:
    """The addresses of this site's images in a post's text, code included (design D3), and ids."""
    return {found[0]: uuid.UUID(found[1]) for found in _LOCAL_IMAGE.finditer(body)}


def local_media_ids(body: str) -> set[uuid.UUID]:
    """The images of this site that a post's text refers to."""
    return set(local_media_addresses(body).values())


def mentioned_media_ids(body: str) -> set[uuid.UUID]:
    """Every id that publishing this text would open to readers, if it is an image's: also in a
    full URL, without a size, in code or in a comment."""
    return {uuid.UUID(found) for found in _MENTIONED_IMAGE.findall(body)}


def _alts(body: str, reference: str) -> list[str]:
    """The alternative texts given to one image in a post's text, in the order written."""
    found = [
        (match.start(), _MARKDOWN_ESCAPE.sub(r"\1", match[1]))
        for match in re.finditer(_MARKDOWN_IMAGE + re.escape(reference), body)
    ]
    source = re.compile(rf"""\ssrc\s*=\s*["']{re.escape(reference)}""", re.IGNORECASE)
    for tag in _IMG_TAG.finditer(body):
        alt = _ALT_ATTRIBUTE.search(tag[0])
        if alt and source.search(tag[0]):
            found.append((tag.start(), html.unescape(alt[1] or alt[2] or "")))
    return [text.strip() for _, text in sorted(found)]


def _candidates(body: str) -> list[tuple[str, uuid.UUID]]:
    """`cover_candidates`, once for each text: readers ask for the same lists over and over."""
    key = hashlib.sha256(body.encode()).digest()
    found = _scanned.get(key)
    if found is None:
        found = _scanned[key] = cover_candidates(body)
        if len(_scanned) > _MAX_SCANNED:
            _scanned.popitem(last=False)
    else:
        _scanned.move_to_end(key)
    return found


async def cover_urls(
    session: AsyncSession, posts: Sequence[tuple[str | None, str]], *, public_site_url: str
) -> list[str | None]:
    """The small picture of each post given as (writer's account, text), with one query for all
    (design D6)."""
    # in a thread: the texts are long, and this runs for every list
    candidates = await asyncio.get_running_loop().run_in_executor(
        _COVER_SCAN, lambda: [_candidates(body) for _, body in posts]
    )
    wanted = {
        (media_id, owner)
        for (owner, _), images in zip(posts, candidates, strict=True)
        for _, media_id in images
    }
    found = await repositories.find_owned_in_use(session, wanted) if wanted else []
    by_id = {media.id: media for media in found}

    def first(owner: str | None, images: list[tuple[str, uuid.UUID]]) -> str | None:
        for address, media_id in images:
            media = by_id.get(media_id)
            if (
                media
                and media.user_id == owner
                and media_url(media) == address
                and gets_thumbnail(media.ext, media.width, media.height)
            ):
                return f"{public_site_url}/media/{media.id.hex}-thumb.jpg"
        return None

    return [first(owner, images) for (owner, _), images in zip(posts, candidates, strict=True)]


def image_not_found(headers: dict[str, str] | None = None) -> NotFoundError:
    return NotFoundError("图片不存在", headers=headers, extra={"code": "not_found"})


def _public_not_found() -> NotFoundError:
    """One answer for every reason, so that a draft's image cannot be told from no image."""
    return image_not_found({"Cache-Control": "no-store"})


def _traffic_used_up(now: datetime) -> TooManyRequestsError:
    """A limit that was set, not a fault: a 503 would count towards the server-error alarm."""
    return TooManyRequestsError(
        "今天的图片流量已用完，明天 00:00 后恢复",
        seconds_to_next_day(now),
        headers={"Cache-Control": "no-store"},
    )


def _gone() -> GoneError:
    return GoneError("这张图片已经找不回", extra={"code": "media_gone"})


def object_key(media: Media) -> str:
    return f"media/{media.id.hex}.{media.ext}"


def trash_key(media: Media) -> str:
    """Where a deleted image waits; the bucket empties it after 30 days (design D11)."""
    return f"trash/{media.id.hex}.{media.ext}"


def _at_any_time() -> None:
    """The site owner's deletes and restores have no time limit."""


@dataclass
class Reading:
    """An image in memory, holding its share of the byte budget until `release` is called."""

    data: bytes
    content_type: str
    release: Callable[[], None]


@dataclass
class _Referrer:
    """A post, as far as it matters to the images it refers to."""

    title: str
    language: str  # of the title
    working_body: str = ""
    public_body: str = ""  # empty unless readers see the post
    public_language: str = "zh"


class MediaService:
    def __init__(
        self,
        session: AsyncSession,
        storage: ObjectStorage,
        clock: Callable[[], datetime],
        memory: ByteBudget,
        *,
        owner_id: str | None,
    ) -> None:
        self._session = session
        self._storage = storage
        self._clock = clock
        self._memory = memory
        # whose images these are; None is the site owner. Public reading does not depend on it.
        self._owner_id = owner_id
        self._limits = limits_for(is_owner=owner_id is None)

    async def upload(self, media_id: uuid.UUID, data: bytes) -> tuple[AdminMedia, bool]:
        """The stored image, and whether this request is the one that stored it."""
        # held until commit, over the write to storage too: uploads of one pool queue, and none
        # slips past; the site owner never waits for anybody else
        await lock_quota(self._session, "media:owner" if self._owner_id is None else "media:guests")
        # the two pools share the ids: without this, both could take one and the later write to
        # storage would replace the other's bytes. Always after the pool's lock, so no deadlock.
        await lock_media_id(self._session, media_id)
        # only now: held while waiting above, it would make this writer's leaving and deletion
        # notice wait for another writer's storage. Neither takes these locks, so no deadlock.
        await hold_membership(self._session, self._owner_id)
        now = self._clock()
        existing = await repositories.find(self._session, media_id, owner_id=self._owner_id)
        # someone else's id is refused like a deleted one, and nothing of that image is told
        if not existing and await repositories.exists(self._session, media_id):
            raise ConflictError("该编号已被使用", extra={"code": "id_in_use"})
        if existing:
            if existing.deleted_at:
                raise ConflictError("该编号已被使用", extra={"code": "id_in_use"})
            return self._view(existing, await self._usage(now)), False

        usage = await self._usage(now)
        limit = usage.daily_limit
        if usage.today_count >= limit:
            raise TooManyRequestsError(
                f"今天已传满 {limit} 张，明天 00:00 后恢复",
                seconds_to_next_day(now),
                extra={"code": "daily_limit", "params": {"limit": limit}},
            )
        image = await asyncio.to_thread(clean_image, data)
        size = len(image.data)
        # cleaning can add a padding byte to what was received
        if size > MAX_FILE_BYTES:
            raise PayloadTooLargeError
        await self._check_bytes(size, usage, now)

        media = Media(
            id=media_id,
            ext=image.ext,
            width=image.width,
            height=image.height,
            size_bytes=size,
            # the clock that the daily count is read against
            created_at=now,
            updated_at=now,
            user_id=self._owner_id,
        )
        await self._storage.put(object_key(media), image.data, _CONTENT_TYPES[image.ext])
        self._session.add(media)
        await self._session.commit()
        usage.total_bytes += size
        usage.today_count += 1
        return self._view(media, usage), True

    async def room_for(self, sizes: Mapping[uuid.UUID, int]) -> None:
        """Refuse now if those of `sizes` (bytes by id) not stored yet would pass a limit.

        Nothing is held: `upload` still checks each one.
        """
        new = [
            size
            for media_id, size in sizes.items()
            if not await repositories.exists(self._session, media_id)
        ]
        if not new:
            return
        now = self._clock()
        usage = await self._usage(now)
        if usage.today_count + len(new) > usage.daily_limit:
            left = max(usage.daily_limit - usage.today_count, 0)
            raise TooManyRequestsError(
                f"今天还能传 {left} 张，本包要 {len(new)} 张，明天 00:00 后恢复",
                seconds_to_next_day(now),
            )
        await self._check_bytes(sum(new), usage, now)

    async def find_public(self, name: str) -> Media:
        """The image at /media/`name`, if readers may see it; reads no bytes."""
        matched = _PUBLIC_NAME.match(name)
        media = matched and await repositories.find_public(self._session, uuid.UUID(matched[1]))
        if not media or media_url(media) != f"/media/{name}":
            raise _public_not_found()
        return media

    async def read_public(self, media: Media, traffic: DailyByteCounter) -> Reading:
        """The bytes and type of an image found by `find_public`, within the day's traffic."""
        now = self._clock()
        # asked before the read, so that nothing is loaded only to be refused
        if not traffic.fits(media.size_bytes, now):
            raise _traffic_used_up(now)
        reading = await self._read(media, object_key(media))
        if reading is None:
            raise _public_not_found()
        # other reads may have used up the day meanwhile
        if not traffic.allow(len(reading.data), now):
            reading.release()
            raise _traffic_used_up(now)
        return reading

    async def find_public_thumbnail(self, name: str) -> Media:
        """The image whose small picture is at /media/`name`, if readers may see the image and it
        is one that gets a small picture; reads no bytes."""
        matched = _THUMBNAIL_NAME.fullmatch(name)
        media = matched and await repositories.find_public(self._session, uuid.UUID(matched[1]))
        if not media or not gets_thumbnail(media.ext, media.width, media.height):
            raise _public_not_found()
        return media

    async def read_thumbnail(
        self, media: Media, traffic: DailyByteCounter, thumbnails: Thumbnails
    ) -> bytes:
        """The small picture of an image found by `find_public_thumbnail`, within the day's
        traffic, which it counts towards with its own size."""
        now = self._clock()
        data = thumbnails.cached(media.id)
        # before it is made: the most it can take, so that nothing is made only to be refused
        if not traffic.fits(MAX_THUMBNAIL_BYTES if data is None else len(data), now):
            raise _traffic_used_up(now)
        if data is None:
            # the connection goes back before the queue; `_read` takes memory only at its turn
            await self._session.close()
            try:
                data = await thumbnails.make(
                    media.id, partial(self._read, media, object_key(media))
                )
            except ThumbnailFailed:
                raise _public_not_found() from None
            if data is None:
                raise _public_not_found()
        # after the queue it may be another day, whose count an earlier time would reset
        now = self._clock()
        if not traffic.allow(len(data), now):
            raise _traffic_used_up(now)
        return data

    async def read_for_author(self, media_id: uuid.UUID, *, deleted: bool = False) -> Reading:
        """Any image that is not deleted, published or not; with `deleted`, also one that can
        still be restored, which the images page shows so that the author can tell which it is."""
        media = await repositories.find(self._session, media_id, owner_id=self._owner_id)
        if media is None:
            raise image_not_found()
        key = object_key(media)
        if media.deleted_at:
            if not deleted or media.deleted_at < self._clock() - RECOVERY:
                raise image_not_found()
            key = trash_key(media)
        reading = await self._read(media, key)
        if reading is None:
            raise image_not_found()
        return reading

    async def list_images(self, *, page: int, page_size: int) -> AdminMediaPage:
        now = self._clock()
        deleted_after = now - RECOVERY
        total = await repositories.count_listed(
            self._session, owner_id=self._owner_id, deleted_after=deleted_after
        )
        offset = (page - 1) * page_size
        # past the end there is nothing to fetch, and a huge page would overflow the database offset
        images = (
            await repositories.list_listed(
                self._session,
                owner_id=self._owner_id,
                deleted_after=deleted_after,
                offset=offset,
                limit=page_size,
            )
            if offset < total
            else []
        )
        return AdminMediaPage(
            items=await self._items(images),
            page=page,
            page_size=page_size,
            total=total,
            usage=await self._usage(now),
        )

    async def delete(self, media_id: uuid.UUID) -> None:
        """Hide the image at once and keep its bytes while it can come back."""
        await self.hide(media_id)
        # also when it was already gone, perhaps with the original left behind
        await self.remove_leftover(media_id, if_deleted=True)

    async def restore(self, media_id: uuid.UUID) -> AdminMedia:
        media = await self._unhide(media_id, _at_any_time)
        # also when nothing was deleted: an earlier restore may have left the copy behind
        await self.remove_leftover(media_id, if_deleted=False)
        return self._view(media, await self._usage(self._clock()))

    async def hide(
        self, media_id: uuid.UUID, before_commit: Callable[[], None] = _at_any_time
    ) -> None:
        """A delete without `remove_leftover`; `before_commit` raises to call it off."""
        await hold_membership(self._session, self._owner_id)
        media = await repositories.lock(self._session, media_id, owner_id=self._owner_id)
        if media is None:
            raise image_not_found()
        if media.deleted_at:
            return
        # "no source" can also be "access denied": either way there is nothing to restore from
        if not await self._storage.copy(object_key(media), trash_key(media)):
            logger.error("image object not copied: %s", object_key(media))
            raise StorageUnavailable
        before_commit()
        media.deleted_at = self._clock()
        await self._session.commit()

    async def bring_back(
        self, media_id: uuid.UUID, before_commit: Callable[[], None]
    ) -> AdminMedia:
        """A restore without `remove_leftover`; `before_commit` raises to call it off."""
        # the same before and after, and nothing may fail once the image is back
        usage = await self._usage(self._clock())
        return self._view(await self._unhide(media_id, before_commit), usage)

    async def _unhide(self, media_id: uuid.UUID, before_commit: Callable[[], None]) -> Media:
        await hold_membership(self._session, self._owner_id)
        media = await repositories.lock(self._session, media_id, owner_id=self._owner_id)
        if media is None:
            raise image_not_found()
        if media.deleted_at:
            if media.deleted_at < self._clock() - RECOVERY:
                raise _gone()
            if not await self._storage.copy(trash_key(media), object_key(media)):
                logger.error("image object missing: %s", trash_key(media))
                raise _gone()
            before_commit()
            media.deleted_at = None
            await self._session.commit()
        return media

    async def remove_leftover(self, media_id: uuid.UUID, *, if_deleted: bool) -> None:
        """Drop the copy that a delete (`if_deleted`) or a restore left behind. Locked (again),
        because the opposite action may have come in between and need it."""
        # before the image, as every other write: leaving and the deletion notice lock in this
        # order too, and would keep the writer's row while they wait for the image. A writer who
        # is gone has no image here any more.
        if self._owner_id is not None:
            await lock_member(self._session, self._owner_id)
        media = await repositories.lock(self._session, media_id, owner_id=self._owner_id)
        if media and (media.deleted_at is not None) == if_deleted:
            key = object_key(media) if if_deleted else trash_key(media)
            try:
                await self._storage.delete(key)
            except StorageUnavailable:
                # the change stands: the row decides who sees the image
                logger.error("image object not removed: %s", key)
        await self._session.commit()

    async def _items(self, images: Sequence[Media]) -> list[AdminMediaItem]:
        if not images:
            return []
        referrers = await self._referrers([media.id for media in images])
        items = []
        for media in images:
            reference = repositories.reference(media.id)
            posts, alts = [], []
            for post_id, post in referrers:
                published = reference in post.public_body
                if not published and reference not in post.working_body:
                    continue
                posts.append(
                    AdminMediaPost(
                        id=post_id,
                        title=post.title,
                        published=published,
                        language=cast(Language, post.language),  # the column's check
                    )
                )
                # without a working copy `working_body` is empty, and gives no text
                alts += [(alt, post.language) for alt in _alts(post.working_body, reference)]
                alts += [(alt, post.public_language) for alt in _alts(post.public_body, reference)]
            alt, alt_language = next((found for found in alts if found[0]), ("", "zh"))
            items.append(
                AdminMediaItem(
                    id=media.id,
                    url=media_url(media),
                    width=media.width,
                    height=media.height,
                    size_bytes=media.size_bytes,
                    created_at=media.created_at.astimezone(UTC),
                    deleted_at=media.deleted_at.astimezone(UTC) if media.deleted_at else None,
                    alt=alt,
                    alt_language=cast(Language, alt_language),
                    posts=posts,
                )
            )
        return items

    async def _referrers(self, media_ids: list[uuid.UUID]) -> list[tuple[uuid.UUID, _Referrer]]:
        """The posts that refer to any of the images, last saved first."""
        public = {
            row.id: row
            for row in await repositories.find_public_referrers(
                self._session, media_ids, owner_id=self._owner_id
            )
        }
        working = await repositories.find_working_referrers(
            self._session, media_ids, owner_id=self._owner_id, also=list(public)
        )
        found = {}
        for row in working:
            post = found[row.id] = _Referrer(
                row.title, row.language, working_body=row.body_markdown
            )
            if row.id in public:
                post.public_body = public[row.id].body_markdown
                post.public_language = public[row.id].language
        # a post written to the database directly has no working copy
        for post_id, row in public.items():
            if post_id not in found:
                found[post_id] = _Referrer(
                    row.title,
                    row.language,
                    public_body=row.body_markdown,
                    public_language=row.language,
                )
        return list(found.items())

    async def _read(self, media: Media, key: str) -> Reading | None:
        # the connection goes back first: neither the queue nor a slow read may keep one from
        # the pages
        await self._session.close()
        size = media.size_bytes
        # taken before the read, so that what is being read counts too
        if not await self._memory.acquire(size):
            raise StorageUnavailable(headers={"Cache-Control": "no-store"})
        release = partial(self._memory.release, size)
        try:
            data = await self._storage.get(key)
        except BaseException:
            release()
            raise
        if data is None:
            release()
            logger.error("image object missing: %s", key)
            return None
        return Reading(data, _CONTENT_TYPES[media.ext], release)

    async def _check_bytes(self, size: int, usage: MediaUsage, now: datetime) -> None:
        """Refuse `size` more bytes past the writer's own limit, then, unless the writer is the
        site owner, past what everybody else may keep together."""
        if usage.total_bytes + size > usage.total_limit_bytes:
            raise _storage_full(usage.total_bytes, usage.total_limit_bytes)
        if self._owner_id is None:
            return
        guests = await repositories.stored_bytes_guests(self._session, deleted_after=now - RECOVERY)
        if guests + size > GUEST_IMAGE_BYTES:
            # the sentence alone: no amount of anybody's
            raise ConflictError("全站图片空间已满，请联系站长", extra={"code": "site_full"})

    async def _usage(self, now: datetime) -> MediaUsage:
        """The writer's own."""
        return MediaUsage(
            total_bytes=await repositories.stored_bytes(
                self._session, deleted_after=now - RECOVERY, owner_id=self._owner_id
            ),
            total_limit_bytes=self._limits.image_bytes,
            today_count=await repositories.count_created_since(
                self._session, day_start(now), owner_id=self._owner_id
            ),
            daily_limit=self._limits.daily_images,
        )

    def _view(self, media: Media, usage: MediaUsage) -> AdminMedia:
        return AdminMedia(
            id=media.id,
            url=media_url(media),
            width=media.width,
            height=media.height,
            size_bytes=media.size_bytes,
            usage=usage,
        )

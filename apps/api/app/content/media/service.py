"""Keeping uploaded images, within the author's limits (design D8, D12)."""

from __future__ import annotations

import asyncio
import uuid
from collections.abc import Callable
from datetime import datetime, timedelta
from zoneinfo import ZoneInfo

from sqlalchemy.ext.asyncio import AsyncSession

from app.content.media import repositories
from app.content.media.models import Media
from app.content.media.schemas import AdminMedia, MediaUsage
from app.core.errors import ConflictError, PayloadTooLargeError, TooManyRequestsError
from app.core.images import clean_image
from app.core.quota import lock_quota
from app.core.storage import ObjectStorage

MAX_FILE_BYTES = 5 * 1024 * 1024
TOTAL_LIMIT_BYTES = 2 * 1024**3
DAILY_LIMIT = 50
# how long a deleted image can be restored, and so still takes up room
RECOVERY = timedelta(days=30)
# the author's day
_ZONE = ZoneInfo("Asia/Shanghai")
_CONTENT_TYPES = {"jpg": "image/jpeg", "png": "image/png", "webp": "image/webp", "gif": "image/gif"}


def media_url(media: Media) -> str:
    """Relative, and fixed for good: posts keep it in their text."""
    return f"/media/{media.id.hex}-{media.width}x{media.height}.{media.ext}"


def size_text(size: int) -> str:
    """Rounded down, so that an amount under a limit never reads as the limit."""
    if size < 1024**3:
        return f"{size // 1024**2} MB"
    hundredths = size * 100 // 1024**3
    return f"{hundredths // 100}.{hundredths % 100:02d} GB"


def _day_start(now: datetime) -> datetime:
    return now.astimezone(_ZONE).replace(hour=0, minute=0, second=0, microsecond=0)


class MediaService:
    def __init__(
        self, session: AsyncSession, storage: ObjectStorage, clock: Callable[[], datetime]
    ) -> None:
        self._session = session
        self._storage = storage
        self._clock = clock

    async def upload(self, media_id: uuid.UUID, data: bytes) -> tuple[AdminMedia, bool]:
        """The stored image, and whether this request is the one that stored it."""
        # held until commit, over the write to storage too: uploads queue, and none slips past
        await lock_quota(self._session, "media")
        now = self._clock()
        existing = await repositories.find(self._session, media_id)
        if existing:
            if existing.deleted_at:
                raise ConflictError("该编号已被使用", extra={"code": "id_in_use"})
            return self._view(existing, await self._usage(now)), False

        usage = await self._usage(now)
        if usage.today_count >= DAILY_LIMIT:
            midnight = _day_start(now) + timedelta(days=1)
            raise TooManyRequestsError(
                f"今天已传满 {DAILY_LIMIT} 张，明天 00:00 后恢复",
                int((midnight - now).total_seconds()),
            )
        image = await asyncio.to_thread(clean_image, data)
        size = len(image.data)
        # cleaning can add a padding byte to what was received
        if size > MAX_FILE_BYTES:
            raise PayloadTooLargeError
        if usage.total_bytes + size > TOTAL_LIMIT_BYTES:
            raise ConflictError(
                f"图片已用 {size_text(usage.total_bytes)}（上限 2 GB）。"
                "删掉不用的图片，30 天后腾出空间",
                extra={"code": "storage_full"},
            )

        await self._storage.put(
            f"media/{media_id.hex}.{image.ext}", image.data, _CONTENT_TYPES[image.ext]
        )
        media = Media(
            id=media_id,
            ext=image.ext,
            width=image.width,
            height=image.height,
            size_bytes=size,
            # the clock that the daily count is read against
            created_at=now,
            updated_at=now,
        )
        self._session.add(media)
        await self._session.commit()
        usage.total_bytes += size
        usage.today_count += 1
        return self._view(media, usage), True

    async def _usage(self, now: datetime) -> MediaUsage:
        return MediaUsage(
            total_bytes=await repositories.stored_bytes(
                self._session, deleted_after=now - RECOVERY
            ),
            total_limit_bytes=TOTAL_LIMIT_BYTES,
            today_count=await repositories.count_created_since(self._session, _day_start(now)),
            daily_limit=DAILY_LIMIT,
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

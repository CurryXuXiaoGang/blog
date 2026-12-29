"""Usage limits (design D12). Days are the author's: Asia/Shanghai."""

from __future__ import annotations

from datetime import date, datetime, timedelta
from zoneinfo import ZoneInfo

from app.core.quota.repositories import lock_quota

__all__ = ["DailyByteCounter", "day_start", "lock_quota", "seconds_to_next_day"]

_ZONE = ZoneInfo("Asia/Shanghai")


def day_start(now: datetime) -> datetime:
    return now.astimezone(_ZONE).replace(hour=0, minute=0, second=0, microsecond=0)


def seconds_to_next_day(now: datetime) -> int:
    return int((day_start(now) + timedelta(days=1) - now).total_seconds())


class DailyByteCounter:
    """Bytes sent today, held in the process: a restart starts again from nothing."""

    def __init__(self, limit: int) -> None:
        self.limit = limit
        self._day: date | None = None
        self._used = 0

    def fits(self, size: int, now: datetime) -> bool:
        """Whether `size` more bytes fit today; counts nothing."""
        day = day_start(now).date()
        if day != self._day:
            self._day, self._used = day, 0
        return self._used + size <= self.limit

    def allow(self, size: int, now: datetime) -> bool:
        """`fits`, and the bytes that do are counted."""
        if not self.fits(size, now):
            return False
        self._used += size
        return True

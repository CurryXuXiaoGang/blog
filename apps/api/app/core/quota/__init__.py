"""Usage limits (design D12). Days are the author's: Asia/Shanghai."""

from __future__ import annotations

import asyncio
from datetime import date, datetime, timedelta
from zoneinfo import ZoneInfo

from app.core.quota.repositories import lock_quota

__all__ = ["ByteBudget", "DailyByteCounter", "day_start", "lock_quota", "seconds_to_next_day"]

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


class ByteBudget:
    """Bytes held in memory at one time, for this process. Who does not fit queues, first come
    first served, and gives up after `wait_seconds`."""

    def __init__(self, limit: int, *, wait_seconds: float) -> None:
        self.limit = limit
        self.wait_seconds = wait_seconds
        self.used = 0
        self._turn = asyncio.Lock()  # wakes its waiters in the order they came
        self._freed = asyncio.Event()

    async def acquire(self, size: int) -> bool:
        """False when there was no room in time; otherwise `release(size)` is the caller's."""
        try:
            async with asyncio.timeout(self.wait_seconds), self._turn:
                while self.used + size > self.limit:
                    self._freed.clear()
                    await self._freed.wait()
                # nothing is awaited from here on, so no time-out can lose what is taken
                self.used += size
        except TimeoutError:
            return False
        return True

    def release(self, size: int) -> None:
        self.used -= size
        self._freed.set()

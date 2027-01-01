"""Usage limits (design D12). Days are the author's: Asia/Shanghai."""

from __future__ import annotations

import asyncio
import logging
import math
from asyncio import sleep
from collections import OrderedDict
from collections.abc import Callable, Sequence
from datetime import date, datetime, timedelta
from zoneinfo import ZoneInfo

from app.core.quota.repositories import lock_media_id, lock_quota

__all__ = [
    "ByteBudget",
    "DailyByteCounter",
    "KeyedWindowCounter",
    "WindowCounter",
    "day_start",
    "lock_media_id",
    "lock_quota",
    "run_counter_expiry",
    "seconds_to_next_day",
]

logger = logging.getLogger(__name__)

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


class WindowCounter:
    """At most `limit` uses in a window that opens with its first use; held in the process."""

    def __init__(self, limit: int, window_seconds: int) -> None:
        self.limit = limit
        self._window = timedelta(seconds=window_seconds)
        self._opened: datetime | None = None
        self._used = 0

    def expired(self, now: datetime) -> bool:
        """Whether no window is open at `now`."""
        # a clock set back opens a new window too, so nobody waits longer than one
        return self._opened is None or not self._opened <= now < self._opened + self._window

    def wait(self, now: datetime) -> int:
        """The seconds until a use is allowed, 0 when one is now; counts nothing."""
        if self._opened is None or self.expired(now) or self._used < self.limit:
            return 0
        return math.ceil((self._opened + self._window - now).total_seconds())

    def take(self, now: datetime) -> int:
        """0 when this use is allowed, and counted; otherwise the seconds until the next one is."""
        if self._opened is None or self.expired(now):
            self._opened, self._used = now, 0
        if wait := self.wait(now):
            return wait
        self._used += 1
        return 0

    def give_back(self, taken: datetime) -> None:
        """Uncounts the use allowed at `taken`, unless its window is over. A window left with no
        use was never opened."""
        if self._opened is None or self.expired(taken):
            return
        self._used -= 1
        if not self._used:
            self._opened = None


class KeyedWindowCounter:
    """A `WindowCounter` for each key, at most `max_keys` of them, the longest unused
    dropped first; held in the process."""

    def __init__(self, limit: int, window_seconds: int, max_keys: int = 10_000) -> None:
        self.limit = limit
        self.window_seconds = window_seconds
        self.max_keys = max_keys
        self._counters: OrderedDict[str, WindowCounter] = OrderedDict()

    def take(self, key: str, now: datetime) -> int:
        """`WindowCounter.take` for this key."""
        counter = self._counters.get(key)
        if counter is None:
            if len(self._counters) >= self.max_keys:
                self._counters.popitem(last=False)
            counter = self._counters[key] = WindowCounter(self.limit, self.window_seconds)
        else:
            self._counters.move_to_end(key)
        return counter.take(now)

    def give_back(self, key: str, taken: datetime) -> None:
        """`WindowCounter.give_back` for this key."""
        if counter := self._counters.get(key):
            counter.give_back(taken)

    def wait(self, key: str, now: datetime) -> int:
        """`WindowCounter.wait` for this key."""
        counter = self._counters.get(key)
        return 0 if counter is None else counter.wait(now)

    def expire(self, now: datetime) -> None:
        """Forgets every key whose window is over."""
        for key in [k for k, counter in self._counters.items() if counter.expired(now)]:
            del self._counters[key]

    def drop(self, key: str) -> None:
        """Forgets this key, whatever it has counted."""
        self._counters.pop(key, None)


async def run_counter_expiry(
    clock: Callable[[], datetime], counters: Sequence[KeyedWindowCounter]
) -> None:
    """Every minute, forgets the keys of `counters` whose window is over, whether or not anybody
    asks again; until cancelled. No error of a pass ends it (post-reactions design D49)."""
    while True:
        await sleep(60)
        try:
            now = clock()
            for counter in counters:
                counter.expire(now)
        except Exception as error:
            # the type alone: a message could name an account
            logger.error("rate limits: expiry failed error=%s", type(error).__name__)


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

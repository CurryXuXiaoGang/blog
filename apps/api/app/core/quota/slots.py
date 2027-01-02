"""Places for work under way, held in the process: a restart starts again with all of them free."""

from __future__ import annotations

import asyncio
from collections import Counter


class Slots:
    """One place for each key at a time, and at most `total` together (None: any number)."""

    def __init__(self, total: int | None) -> None:
        self.total = total
        self._taken: set[str] = set()

    def enter(self, key: str) -> bool:
        """Never waits. True when the place was free: `leave(key)` is then the caller's, and
        only then."""
        if key in self._taken or (self.total is not None and len(self._taken) >= self.total):
            return False
        self._taken.add(key)
        return True

    def leave(self, key: str) -> None:
        self._taken.remove(key)


class Places:
    """At most `per_key` places for each key at a time and `total` together. Who finds the key's
    taken is refused at once; who finds all taken waits up to `wait_seconds`, in the order of
    asking, and counts for its key meanwhile."""

    def __init__(self, per_key: int, total: int, *, wait_seconds: float) -> None:
        self.per_key = per_key
        self.total = total
        self.wait_seconds = wait_seconds
        self._taken: Counter[str] = Counter()
        self._free = asyncio.Semaphore(total)

    async def enter(self, key: str) -> bool:
        """True when there was a place: `leave(key)` is then the caller's, and only then."""
        if self._taken[key] >= self.per_key:
            return False
        self._taken[key] += 1
        try:
            async with asyncio.timeout(self.wait_seconds):
                await self._free.acquire()
        except BaseException as error:
            self._forget(key)
            if isinstance(error, TimeoutError):
                return False
            raise
        return True

    def leave(self, key: str) -> None:
        self._free.release()
        self._forget(key)

    def _forget(self, key: str) -> None:
        self._taken[key] -= 1
        if not self._taken[key]:
            del self._taken[key]


class Turns:
    """At most `per_key` places for each key at a time, and no limit together. Who finds the key's
    taken waits up to `wait_seconds`, in the order of asking. A key is remembered only while a
    place of its is taken or waited for."""

    def __init__(self, per_key: int, *, wait_seconds: float) -> None:
        self.per_key = per_key
        self.wait_seconds = wait_seconds
        self._keys: dict[str, asyncio.Semaphore] = {}
        self._users: Counter[str] = Counter()  # holding or waiting

    async def enter(self, key: str) -> bool:
        """True when there was a place in time: `leave(key)` is then the caller's, and only then."""
        free = self._keys.get(key)
        if free is None:
            free = self._keys[key] = asyncio.Semaphore(self.per_key)
        self._users[key] += 1
        try:
            async with asyncio.timeout(self.wait_seconds):
                await free.acquire()
        except BaseException as error:
            self._forget(key)
            if isinstance(error, TimeoutError):
                return False
            raise
        return True

    def leave(self, key: str) -> None:
        self._keys[key].release()
        self._forget(key)

    def _forget(self, key: str) -> None:
        self._users[key] -= 1
        if not self._users[key]:
            del self._users[key], self._keys[key]

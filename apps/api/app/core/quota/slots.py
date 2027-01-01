"""Places for work under way, held in the process: a restart starts again with all of them free."""

from __future__ import annotations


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

"""One export asked for several times is counted once (fix-export-repeat-download); held in the
process."""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime, timedelta

from app.core.quota import KeyedWindowCounter

_OPEN = timedelta(seconds=900)
_SENDS = 30  # requests with content, so that one count cannot make the archive for ever


@dataclass
class _Export:
    digest: str
    at: datetime  # what the archive is dated, so that it is the same bytes every time
    left: int = _SENDS

    def over(self, now: datetime) -> bool:
        # a clock set back ends it too, as it ends a counter's window
        return not self.at <= now < self.at + _OPEN


class ExportCounts(KeyedWindowCounter):
    """3 new exports in 24 hours for each key, and the one now open for each."""

    def __init__(self) -> None:
        super().__init__(3, 86400)
        self._open: dict[str, _Export] = {}

    def _current(self, key: str, digest: str, now: datetime) -> _Export | None:
        found = self._open.get(key)
        if found is None or found.digest != digest or not found.left or found.over(now):
            return None
        return found

    def open(self, key: str, now: datetime) -> bool:
        """Whether an export of this key is still open, whatever it holds and has had."""
        found = self._open.get(key)
        return found is not None and not found.over(now)

    def held(self, key: str, digest: str, now: datetime) -> datetime | None:
        """When the export that may be had again was made, or None."""
        found = self._current(key, digest, now)
        return None if found is None else found.at

    def spent(self, key: str, digest: str, now: datetime) -> bool:
        """Whether this export is still open and has had all its requests."""
        found = self._open.get(key)
        return bool(found and found.digest == digest and not found.left and not found.over(now))

    def claim(self, key: str, digest: str, now: datetime, *, spend: bool) -> datetime | int:
        """When the export to send was made, or the seconds until a new one is allowed;
        `spend` for a request that gets content."""
        found = self._current(key, digest, now)
        if found is None:
            if wait := self.take(key, now):
                return wait
            found = self._open[key] = _Export(digest, now)
        if spend:
            found.left -= 1
        return found.at

    def expire(self, now: datetime) -> None:
        super().expire(now)
        for key in [k for k, found in self._open.items() if found.over(now)]:
            del self._open[key]

    def drop(self, key: str) -> None:
        super().drop(key)
        self._open.pop(key, None)

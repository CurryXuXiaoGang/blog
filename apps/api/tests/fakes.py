from __future__ import annotations

from datetime import UTC, datetime, timedelta


class FakeClock:
    """In-memory clock for tests.

    The default start is 5 seconds past a minute boundary so that fixed-window
    rate-limit tests do not accidentally straddle two windows.
    """

    def __init__(
        self,
        start: datetime = datetime(2026, 12, 14, 8, 0, 5, tzinfo=UTC),
    ) -> None:
        self._current = start

    def now(self) -> datetime:
        return self._current

    def advance(self, seconds: float) -> None:
        self._current += timedelta(seconds=seconds)

    def set(self, value: datetime) -> None:
        self._current = value

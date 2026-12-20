from __future__ import annotations

from datetime import UTC, datetime
from typing import Protocol


class Clock(Protocol):
    """Protocol for a clock that provides the current time."""

    def now(self) -> datetime: ...


class SystemClock:
    """Real clock backed by the system time (UTC)."""

    def now(self) -> datetime:
        return datetime.now(UTC)

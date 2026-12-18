from __future__ import annotations

import asyncio
import re
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta

from app.core.email.sender import EmailSendError


@dataclass
class SentEmail:
    to: str
    subject: str
    body: str


class FakeEmailSender:
    """In-memory email sender for tests.

    Attributes are plain and mutable so individual tests can configure them
    after construction::

        email_sender.delay_seconds = 0.05
        email_sender.rejecting = True
    """

    def __init__(self, delay_seconds: float = 0) -> None:
        self.delay_seconds = delay_seconds
        self.sent: list[SentEmail] = []
        self.rejecting: bool = False

    async def send(self, *, to: str, subject: str, body: str) -> None:
        if self.delay_seconds:
            await asyncio.sleep(self.delay_seconds)
        if self.rejecting:
            raise EmailSendError("FakeEmailSender: rejecting is True")
        self.sent.append(SentEmail(to=to, subject=subject, body=body))

    def last_code(self) -> str:
        """Return the 6-digit verification code from the most recent email body."""
        if not self.sent:
            raise ValueError("No emails have been sent")
        match = re.search(r"\d{6}", self.sent[-1].body)
        if not match:
            raise ValueError("No 6-digit code found in last email body")
        return match.group()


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

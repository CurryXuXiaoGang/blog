from __future__ import annotations

from typing import Protocol, runtime_checkable


class EmailSendError(Exception):
    """Raised by any EmailSender implementation when the send operation fails."""


@runtime_checkable
class EmailSender(Protocol):
    """Protocol satisfied by every email-sending adapter."""

    async def send(self, *, to: str, subject: str, body: str) -> None:
        """Send an email.  Raises ``EmailSendError`` on failure."""
        ...

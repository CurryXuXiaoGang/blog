from __future__ import annotations

from typing import TYPE_CHECKING

from app.core.email.console import ConsoleEmailSender
from app.core.email.sender import EmailSender
from app.core.email.ses import build_ses_email_sender

if TYPE_CHECKING:
    from app.core.config import Settings


def build_email_sender(settings: Settings) -> EmailSender:
    """Return the appropriate ``EmailSender`` for the current environment."""
    if settings.mail_backend == "console":
        return ConsoleEmailSender()
    return build_ses_email_sender(settings)

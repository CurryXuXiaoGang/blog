from __future__ import annotations

import asyncio
import logging
from typing import TYPE_CHECKING, Any

from botocore.exceptions import BotoCoreError, ClientError

from app.core.email.sender import EmailSendError

if TYPE_CHECKING:
    from app.core.config import Settings

_logger = logging.getLogger(__name__)


class SesEmailSender:
    """Email sender backed by Amazon SES v2.

    ``client`` is a boto3 SESv2 client (or any object with a matching
    ``send_email`` method).  Credentials come from the ECS task role at
    runtime; no credentials are needed at construction time.
    """

    def __init__(
        self,
        client: Any,
        from_address: str,
        timeout_seconds: float = 10.0,
    ) -> None:
        self._client = client
        self._from_address = from_address
        self._timeout = timeout_seconds

    async def send(self, *, to: str, subject: str, body: str) -> None:
        """Send a plain-text email via SES.  Raises ``EmailSendError`` on failure."""
        params: dict[str, Any] = {
            "FromEmailAddress": self._from_address,
            "Destination": {"ToAddresses": [to]},
            "Content": {
                "Simple": {
                    "Subject": {"Data": subject, "Charset": "UTF-8"},
                    "Body": {"Text": {"Data": body, "Charset": "UTF-8"}},
                }
            },
        }
        try:
            await asyncio.wait_for(
                asyncio.to_thread(self._client.send_email, **params),
                timeout=self._timeout,
            )
        except (BotoCoreError, ClientError) as exc:
            # Only log the exception type to avoid leaking recipient addresses (BR-9).
            _logger.error("SES send failed: %s", type(exc).__name__)
            raise EmailSendError("SES send failed") from exc
        except TimeoutError as exc:
            _logger.error("SES send timed out")
            raise EmailSendError("SES send failed") from exc


def build_ses_email_sender(settings: Settings) -> SesEmailSender:
    """Build a production SES sender from application settings."""
    import boto3
    from botocore.config import Config

    client = boto3.client(
        "sesv2",
        region_name=settings.ses_region,
        config=Config(
            connect_timeout=10,
            read_timeout=10,
            retries={"max_attempts": 1},
        ),
    )
    return SesEmailSender(client, settings.ses_from_address)

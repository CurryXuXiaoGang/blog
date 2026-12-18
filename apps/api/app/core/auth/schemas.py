from __future__ import annotations

from typing import Literal

from pydantic import Field

from app.core.schemas import CamelModel


class SendCodeRequest(CamelModel):
    """Request body for ``POST /api/v1/auth/email/send-code``."""

    email: str = Field(..., max_length=320)
    purpose: Literal["register"]


class SendCodeResponse(CamelModel):
    """Response body for a successful send-code request."""

    resend_after_seconds: int

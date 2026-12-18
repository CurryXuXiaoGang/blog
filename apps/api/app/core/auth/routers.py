from __future__ import annotations

from typing import Annotated

from fastapi import APIRouter, Depends

from app.core.auth.deps import enforce_source_rate_limit, get_auth_service
from app.core.auth.schemas import SendCodeRequest, SendCodeResponse
from app.core.auth.service import AuthService

auth_router = APIRouter(prefix="/auth/email", tags=["auth"])


@auth_router.post("/send-code", response_model=SendCodeResponse)
async def send_code(
    body: SendCodeRequest,
    _rate_limit: Annotated[None, Depends(enforce_source_rate_limit)],
    service: Annotated[AuthService, Depends(get_auth_service)],
) -> SendCodeResponse:
    """Issue an email verification code.

    Returns 200 with ``resendAfterSeconds`` on success.
    """
    resend_after_seconds = await service.send_code(body.email)
    return SendCodeResponse(resend_after_seconds=resend_after_seconds)

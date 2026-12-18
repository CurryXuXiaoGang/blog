from __future__ import annotations

from typing import Annotated

from fastapi import APIRouter, Depends
from fastapi.responses import Response

from app.core.auth.deps import enforce_source_rate_limit, get_auth_service
from app.core.auth.schemas import (
    AuthResponse,
    AuthUser,
    LoginRequest,
    RegisterRequest,
    SendCodeRequest,
    SendCodeResponse,
)
from app.core.auth.service import AuthService

auth_router = APIRouter(prefix="/auth", tags=["auth"])


@auth_router.post("/email/send-code", response_model=SendCodeResponse)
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


@auth_router.post("/register", response_model=AuthResponse, status_code=201)
async def register(
    body: RegisterRequest,
    _rate_limit: Annotated[None, Depends(enforce_source_rate_limit)],
    service: Annotated[AuthService, Depends(get_auth_service)],
    response: Response,
) -> AuthResponse:
    """Register a new user account.

    Returns 201 with tokens and user info on success.
    """
    result = await service.register(body.email, body.code, body.password)
    response.headers["Cache-Control"] = "no-store"
    return AuthResponse(
        access_token=result.tokens.access_token,
        refresh_token=result.tokens.refresh_token,
        is_new=result.is_new,
        user=AuthUser(
            id=str(result.user.id),
            nickname=result.user.nickname,
            avatar_url=result.user.avatar_url,
            timezone=result.user.timezone,
        ),
    )


@auth_router.post("/login", response_model=AuthResponse)
async def login(
    body: LoginRequest,
    _rate_limit: Annotated[None, Depends(enforce_source_rate_limit)],
    service: Annotated[AuthService, Depends(get_auth_service)],
    response: Response,
) -> AuthResponse:
    """Authenticate an existing user.

    Returns 200 with tokens and user info on success.
    Sets ``Cache-Control: no-store`` to prevent token caching.
    """
    result = await service.login(body.email, body.password)
    response.headers["Cache-Control"] = "no-store"
    return AuthResponse(
        access_token=result.tokens.access_token,
        refresh_token=result.tokens.refresh_token,
        is_new=result.is_new,
        user=AuthUser(
            id=str(result.user.id),
            nickname=result.user.nickname,
            avatar_url=result.user.avatar_url,
            timezone=result.user.timezone,
        ),
    )

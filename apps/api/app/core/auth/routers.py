from __future__ import annotations

from typing import Annotated

from fastapi import APIRouter, Depends
from fastapi.responses import Response

from app.core.auth.deps import current_user, enforce_source_rate_limit, get_auth_service
from app.core.auth.models import User
from app.core.auth.schemas import (
    AuthResponse,
    AuthUser,
    LoginRequest,
    LogoutResponse,
    MeResponse,
    RefreshRequest,
    RefreshResponse,
    RegisterRequest,
    SendCodeRequest,
    SendCodeResponse,
)
from app.core.auth.service import AuthService
from app.core.auth.tokens import TokenPair
from app.core.problem import problem_responses

auth_router = APIRouter(prefix="/auth", tags=["auth"])
users_router = APIRouter(prefix="/users", tags=["users"])


@auth_router.post(
    "/email/send-code",
    response_model=SendCodeResponse,
    responses=problem_responses(400, 409, 429, 500, 503),
)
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


@auth_router.post(
    "/register",
    response_model=AuthResponse,
    status_code=201,
    responses=problem_responses(400, 409, 429, 500),
)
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


@auth_router.post(
    "/login",
    response_model=AuthResponse,
    responses=problem_responses(400, 401, 429, 500),
)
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


@auth_router.post(
    "/refresh",
    response_model=RefreshResponse,
    status_code=201,
    responses=problem_responses(400, 401, 500),
)
async def refresh(
    body: RefreshRequest,
    service: Annotated[AuthService, Depends(get_auth_service)],
    response: Response,
) -> RefreshResponse:
    """Exchange a valid refresh token for a new token pair.

    Returns 201 with new ``accessToken`` and ``refreshToken``.
    Sets ``Cache-Control: no-store`` to prevent token caching.
    No source rate limit — tokens already provide per-user protection.
    """
    pair: TokenPair = await service.refresh(body.refresh_token)
    response.headers["Cache-Control"] = "no-store"
    return RefreshResponse(
        access_token=pair.access_token,
        refresh_token=pair.refresh_token,
    )


@auth_router.post(
    "/logout",
    response_model=LogoutResponse,
    responses=problem_responses(500),
)
async def logout() -> LogoutResponse:
    """Sign out.

    Stateless — always succeeds.  The client is responsible for discarding
    stored tokens.  No token is required; no server-side state is changed.
    """
    return LogoutResponse(success=True)


@users_router.get(
    "/me",
    response_model=MeResponse,
    responses=problem_responses(401, 500),
)
async def get_me(
    user: Annotated[User, Depends(current_user)],
    response: Response,
) -> MeResponse:
    """Return the authenticated caller's own profile.

    Sets ``Cache-Control: no-store`` to prevent caching of authenticated data.
    """
    response.headers["Cache-Control"] = "no-store"
    return MeResponse(
        id=str(user.id),
        nickname=user.nickname,
        avatar_url=user.avatar_url,
        timezone=user.timezone,
        created_at=user.created_at,
    )

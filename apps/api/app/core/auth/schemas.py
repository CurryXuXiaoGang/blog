from __future__ import annotations

from datetime import datetime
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


class RegisterRequest(CamelModel):
    """Request body for ``POST /api/v1/auth/register``."""

    email: str = Field(..., max_length=320)
    code: str = Field(..., max_length=16)
    password: str = Field(..., max_length=256)


class LoginRequest(CamelModel):
    """Request body for ``POST /api/v1/auth/login``."""

    email: str = Field(..., max_length=320)
    password: str = Field(..., max_length=256)


class AuthUser(CamelModel):
    """User summary returned in authentication responses."""

    id: str
    nickname: str
    avatar_url: str | None
    timezone: str


class AuthResponse(CamelModel):
    """Response body for ``POST /api/v1/auth/register`` and login."""

    access_token: str
    refresh_token: str
    is_new: bool
    user: AuthUser


class RefreshRequest(CamelModel):
    """Request body for ``POST /api/v1/auth/refresh``."""

    refresh_token: str


class RefreshResponse(CamelModel):
    """Response body for a successful token refresh."""

    access_token: str
    refresh_token: str


class LogoutResponse(CamelModel):
    """Response body for ``POST /api/v1/auth/logout``."""

    success: bool


class MeResponse(CamelModel):
    """Response body for ``GET /api/v1/users/me``."""

    id: str
    nickname: str
    avatar_url: str | None
    timezone: str
    created_at: datetime

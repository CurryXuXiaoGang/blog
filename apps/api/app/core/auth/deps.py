from __future__ import annotations

from collections.abc import Callable
from typing import Annotated
from uuid import UUID

from fastapi import Depends, Request
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.auth.models import User
from app.core.auth.passwords import PasswordHasher, get_hasher
from app.core.auth.ratelimit import SourceRateLimiter, extract_source_address
from app.core.auth.repositories import UserRepository, VerificationCodeRepository
from app.core.auth.service import AuthService
from app.core.auth.tokens import InvalidTokenError, TokenService
from app.core.auth.verification import VerificationCodeService, generate_code
from app.core.clock import Clock, SystemClock
from app.core.config import Settings
from app.core.db.session import get_session
from app.core.email.sender import EmailSender
from app.core.errors import UnauthorizedError


def get_clock() -> Clock:
    """Return the system clock.  Override in tests with ``dependency_overrides``."""
    return SystemClock()


def get_app_settings(request: Request) -> Settings:
    """Return the ``Settings`` instance stored on ``app.state``."""
    return request.app.state.settings  # type: ignore[no-any-return]


async def get_rate_limiter(
    request: Request,
    clock: Annotated[Clock, Depends(get_clock)],
) -> SourceRateLimiter:
    """Build a ``SourceRateLimiter`` from the current app's session factory and auth keys."""
    return SourceRateLimiter(
        session_factory=request.app.state.session_factory,
        clock=clock,
        key=request.app.state.auth_keys.code_hash,
    )


def get_email_sender(request: Request) -> EmailSender:
    """Return the ``EmailSender`` stored on ``app.state``.  Override in tests."""
    return request.app.state.email_sender  # type: ignore[no-any-return]


async def enforce_source_rate_limit(
    request: Request,
    limiter: Annotated[SourceRateLimiter, Depends(get_rate_limiter)],
    settings: Annotated[Settings, Depends(get_app_settings)],
) -> None:
    """FastAPI dependency: enforce the per-source fixed-window rate limit.

    Extracts the real client address from ``X-Forwarded-For`` (honouring
    ``trusted_proxy_hops``), then calls ``limiter.hit`` which raises
    ``TooManyRequestsError`` if the limit is exceeded.
    """
    xff = request.headers.get("x-forwarded-for")
    client_host = request.client.host if request.client else None
    address = extract_source_address(xff, client_host, settings.trusted_proxy_hops)
    await limiter.hit(address)


def get_code_factory() -> Callable[[], str]:
    """Return the default verification-code generator.

    Override in tests with ``dependency_overrides`` to inject a deterministic
    code sequence.
    """
    return generate_code


async def get_verification_code_service(
    request: Request,
    session: Annotated[AsyncSession, Depends(get_session)],
    sender: Annotated[EmailSender, Depends(get_email_sender)],
    clock: Annotated[Clock, Depends(get_clock)],
    code_factory: Annotated[Callable[[], str], Depends(get_code_factory)],
) -> VerificationCodeService:
    """Build a ``VerificationCodeService`` for the current request."""
    return VerificationCodeService(
        session=session,
        repo=VerificationCodeRepository(),
        sender=sender,
        clock=clock,
        key=request.app.state.auth_keys.code_hash,
        code_factory=code_factory,
    )


def get_token_service(
    request: Request,
    settings: Annotated[Settings, Depends(get_app_settings)],
    clock: Annotated[Clock, Depends(get_clock)],
) -> TokenService:
    """Build a ``TokenService`` for the current request."""
    return TokenService(
        keys=request.app.state.auth_keys,
        settings=settings,
        clock=clock,
    )


async def current_user(
    request: Request,
    token_service: Annotated[TokenService, Depends(get_token_service)],
    session: Annotated[AsyncSession, Depends(get_session)],
) -> User:
    """FastAPI dependency: resolve the caller's identity from the Bearer token.

    Raises ``UnauthorizedError("缺少 Authorization header")`` when the header is absent.
    Raises ``UnauthorizedError("token 无效或已过期")`` for any other invalid or expired
    token, ensuring callers cannot distinguish tampered tokens from expired ones.
    """
    auth_header = request.headers.get("authorization")
    if auth_header is None:
        raise UnauthorizedError("缺少 Authorization header")

    parts = auth_header.split(" ", 1)
    if len(parts) != 2 or parts[0].lower() != "bearer" or not parts[1].strip():
        raise UnauthorizedError("token 无效或已过期")

    token = parts[1]
    try:
        claims = token_service.decode(token, "access")
    except InvalidTokenError:
        raise UnauthorizedError("token 无效或已过期") from None

    user = await UserRepository.find_by_id(session, UUID(claims.sub))
    if user is None or user.status != 1:
        raise UnauthorizedError("token 无效或已过期")

    return user


async def get_auth_service(
    session: Annotated[AsyncSession, Depends(get_session)],
    code_service: Annotated[VerificationCodeService, Depends(get_verification_code_service)],
    hasher: Annotated[PasswordHasher, Depends(get_hasher)],
    token_service: Annotated[TokenService, Depends(get_token_service)],
    clock: Annotated[Clock, Depends(get_clock)],
) -> AuthService:
    """Build an ``AuthService`` for the current request."""
    return AuthService(
        session=session,
        user_repo=UserRepository(),
        code_service=code_service,
        hasher=hasher,
        token_service=token_service,
        clock=clock,
    )

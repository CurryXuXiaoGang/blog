from __future__ import annotations

from typing import Annotated

from fastapi import Depends, Request

from app.core.auth.ratelimit import SourceRateLimiter, extract_source_address
from app.core.clock import Clock, SystemClock
from app.core.config import Settings
from app.core.email.sender import EmailSender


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

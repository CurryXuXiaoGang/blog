from __future__ import annotations

import hashlib
import hmac
from datetime import UTC, datetime, timedelta
from math import ceil

from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.core.auth.repositories import RateLimitRepository
from app.core.clock import Clock
from app.core.errors import TooManyRequestsError

RATE_LIMIT_MAX: int = 10
RATE_LIMIT_WINDOW_SECONDS: int = 60


def extract_source_address(
    x_forwarded_for: str | None,
    client_host: str | None,
    trusted_hops: int,
) -> str:
    """Return the real client address from ``X-Forwarded-For`` and ``client_host``.

    The header is split on commas; empty segments are removed.  The address
    ``trusted_hops`` positions from the right is taken (1 = rightmost).
    Falls back to ``client_host`` when the header is absent or too short,
    and to ``"unknown"`` when both are unavailable.
    """
    if x_forwarded_for is not None:
        parts = [p.strip() for p in x_forwarded_for.split(",")]
        parts = [p for p in parts if p]
        if len(parts) >= trusted_hops:
            return parts[-trusted_hops]
    if client_host is not None:
        return client_host
    return "unknown"


def source_key(address: str, key: bytes) -> str:
    """Return ``HMAC-SHA256(key, 'rate-limit:<address>')`` as a 64-char hex string."""
    msg = f"rate-limit:{address}".encode()
    return hmac.new(key, msg, hashlib.sha256).hexdigest()


class SourceRateLimiter:
    """Fixed-window rate limiter backed by ``auth_rate_limits`` in PostgreSQL."""

    def __init__(
        self,
        session_factory: async_sessionmaker[AsyncSession],
        clock: Clock,
        key: bytes,
    ) -> None:
        self._session_factory = session_factory
        self._clock = clock
        self._key = key

    async def hit(self, address: str) -> None:
        """Record one request from *address*; raise ``TooManyRequestsError`` if over limit.

        Opens and commits its own session and transaction so concurrent callers
        from multiple app instances all write to the same shared counter.
        """
        now = self._clock.now()
        # Floor *now* to the nearest 60-second boundary (UTC)
        ts = int(now.timestamp())
        window_ts = (ts // RATE_LIMIT_WINDOW_SECONDS) * RATE_LIMIT_WINDOW_SECONDS
        window_start = datetime.fromtimestamp(window_ts, tz=UTC)

        sk = source_key(address, self._key)

        session = self._session_factory()
        try:
            async with session.begin():
                await RateLimitRepository.purge_before(session, now - timedelta(hours=1))
                count = await RateLimitRepository.increment(session, sk, window_start, now)
        finally:
            await session.close()

        if count > RATE_LIMIT_MAX:
            window_end = window_start + timedelta(seconds=RATE_LIMIT_WINDOW_SECONDS)
            retry = max(1, ceil((window_end - now).total_seconds()))
            raise TooManyRequestsError("操作太频繁，请稍后再试", retry)

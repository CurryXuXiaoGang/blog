from __future__ import annotations

from dataclasses import dataclass
from uuid import UUID

import jwt

from app.core.auth.keys import AuthKeys
from app.core.clock import Clock
from app.core.config import Settings


@dataclass(frozen=True)
class TokenPair:
    """A signed access/refresh JWT pair."""

    access_token: str
    refresh_token: str


class TokenService:
    """Issues JWT token pairs for authenticated users.

    Both tokens are HS256-signed.  The access token uses ``keys.access``;
    the refresh token uses ``keys.refresh``.  Payloads contain only ``sub``
    (user id as string), ``iat`` and ``exp`` (integer UTC seconds).
    """

    def __init__(self, keys: AuthKeys, settings: Settings, clock: Clock) -> None:
        self._keys = keys
        self._settings = settings
        self._clock = clock

    def issue_pair(self, user_id: UUID) -> TokenPair:
        """Return a fresh ``TokenPair`` for *user_id*."""
        now = self._clock.now()
        iat = int(now.timestamp())
        sub = str(user_id)

        access_token = jwt.encode(
            {"sub": sub, "iat": iat, "exp": iat + self._settings.jwt_access_ttl_seconds},
            self._keys.access,
            algorithm="HS256",
        )
        refresh_token = jwt.encode(
            {"sub": sub, "iat": iat, "exp": iat + self._settings.jwt_refresh_ttl_seconds},
            self._keys.refresh,
            algorithm="HS256",
        )
        return TokenPair(access_token=access_token, refresh_token=refresh_token)

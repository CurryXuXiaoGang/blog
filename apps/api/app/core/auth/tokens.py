from __future__ import annotations

from dataclasses import dataclass
from typing import Any, Literal
from uuid import UUID

import jwt

from app.core.auth.keys import AuthKeys
from app.core.clock import Clock
from app.core.config import Settings


class InvalidTokenError(Exception):
    """Raised when a JWT token cannot be decoded or fails validation."""


TokenKind = Literal["access", "refresh"]


@dataclass(frozen=True)
class TokenClaims:
    """Decoded and validated JWT claims."""

    sub: str
    iat: int
    exp: int


@dataclass(frozen=True)
class TokenPair:
    """A signed access/refresh JWT pair."""

    access_token: str
    refresh_token: str


class TokenService:
    """Issues and decodes JWT token pairs for authenticated users.

    Both tokens are HS256-signed.  The access token uses ``keys.access``;
    the refresh token uses ``keys.refresh``.  Payloads contain only ``sub``
    (user id as string), ``iat`` and ``exp`` (integer UTC seconds).

    Clock-driven expiry: ``exp <= int(clock.now().timestamp())`` means expired.
    PyJWT's own exp/iat checks are disabled so the application clock governs.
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

    def decode(self, token: str, kind: TokenKind) -> TokenClaims:
        """Decode and validate *token* as the given *kind*.

        Uses ``keys.access`` for ``kind="access"`` and ``keys.refresh`` for
        ``kind="refresh"``.  Verifies the HS256 signature but delegates exp/iat
        checking to the application clock (PyJWT's built-in checks are disabled).

        Raises:
            InvalidTokenError: signature invalid, wrong algorithm, missing claims,
                sub not a valid UUID, or token expired per the application clock.
        """
        key = self._keys.access if kind == "access" else self._keys.refresh
        try:
            payload: dict[str, Any] = jwt.decode(
                token,
                key,
                algorithms=["HS256"],
                options={
                    "verify_exp": False,
                    "verify_iat": False,
                    "require": ["sub", "iat", "exp"],
                },
            )
        except jwt.PyJWTError as exc:
            raise InvalidTokenError("token decode failed") from exc

        sub = payload["sub"]
        try:
            UUID(str(sub))
        except ValueError:
            raise InvalidTokenError("sub is not a valid UUID") from None

        try:
            if isinstance(payload["exp"], bool) or isinstance(payload["iat"], bool):
                raise ValueError("exp/iat must not be bool")
            exp = int(payload["exp"])
            iat = int(payload["iat"])
        except (TypeError, ValueError, OverflowError) as exc:
            raise InvalidTokenError("exp or iat is not a valid integer") from exc

        now = int(self._clock.now().timestamp())
        if exp <= now:
            raise InvalidTokenError("token expired")

        return TokenClaims(sub=str(sub), iat=iat, exp=exp)

"""Verification of the access tokens issued by the login service (design D11)."""

from __future__ import annotations

import asyncio
import logging
import time
from collections.abc import Callable
from dataclasses import dataclass

import httpx
import jwt

from app.core.errors import ServiceUnavailableError, UnauthorizedError

logger = logging.getLogger(__name__)

_AUDIENCE = "curryxu"
_JWKS_PATH = "/api/auth/jwks.json"
_LEEWAY_SECONDS = 30
_FETCH_TIMEOUT_SECONDS = 3.0
_CACHE_SECONDS = 3600
_MIN_FETCH_INTERVAL_SECONDS = 30


@dataclass(frozen=True)
class Identity:
    """Who the token is for; *mfa* says the session passed two-step verification."""

    sub: str
    mfa: bool


def _unauthenticated(reason: str) -> UnauthorizedError:
    # only the code and an exception class name are logged, never the token or its claims
    logger.info("authentication failed: unauthenticated (%s)", reason)
    return UnauthorizedError("请先登录", extra={"code": "unauthenticated"})


class TokenVerifier:
    def __init__(
        self,
        service_url: str,
        http: httpx.AsyncClient,
        clock: Callable[[], float] = time.monotonic,
    ) -> None:
        self.service_url = service_url
        self.http = http
        self._clock = clock
        self._keys: dict[str, jwt.PyJWK] = {}
        self._fetched_at = 0.0
        self._attempted_at: float | None = None
        self._failure: str | None = None  # exception class name of the latest fetch, if it failed
        self._lock = asyncio.Lock()

    async def verify(self, token: str | None) -> Identity:
        if not token:
            raise _unauthenticated("no token")
        try:
            kid = jwt.get_unverified_header(token).get("kid")
        except jwt.PyJWTError as error:
            raise _unauthenticated(type(error).__name__) from None
        if not isinstance(kid, str) or not kid:
            raise _unauthenticated("no kid")

        key = await self._key(kid)
        try:
            claims = jwt.decode(
                token,
                key.key,
                algorithms=["RS256"],
                audience=_AUDIENCE,
                issuer=self.service_url,
                leeway=_LEEWAY_SECONDS,
                options={"require": ["exp", "iss", "aud", "sub"]},
            )
        except jwt.PyJWTError as error:
            raise _unauthenticated(type(error).__name__) from None

        sub = claims["sub"]  # required above, and PyJWT rejects a sub that is not a string
        if not sub:
            raise _unauthenticated("empty sub")
        amr = claims.get("amr")
        return Identity(sub=sub, mfa=isinstance(amr, list) and "mfa" in amr)

    async def _key(self, kid: str) -> jwt.PyJWK:
        key = self._keys.get(kid)
        if key and self._clock() - self._fetched_at < _CACHE_SECONDS:
            return key

        # one fetch for all concurrent requests: whoever waited here sees the attempt time
        async with self._lock:
            now = self._clock()
            stale = kid not in self._keys or now - self._fetched_at >= _CACHE_SECONDS
            due = (
                self._attempted_at is None
                or now - self._attempted_at >= _MIN_FETCH_INTERVAL_SECONDS
            )
            if stale and due:
                await self._fetch(now)

        # a key already known stays usable while a refresh fails
        if key := self._keys.get(kid):
            return key
        if self._failure is None:
            raise _unauthenticated("unknown kid")
        logger.warning("authentication failed: auth_unavailable (%s)", self._failure)
        raise ServiceUnavailableError(
            "暂时无法验证登录状态，请稍后重试", extra={"code": "auth_unavailable"}
        )

    async def _fetch(self, now: float) -> None:
        self._attempted_at = now
        self._failure = "CancelledError"  # stands if the request is cancelled mid-fetch
        try:
            response = await self.http.get(
                self.service_url + _JWKS_PATH, timeout=_FETCH_TIMEOUT_SECONDS
            )
            response.raise_for_status()
            body = response.json()
            if not isinstance(body, dict):
                raise ValueError("not a key set")
            keys = jwt.PyJWKSet.from_dict(body).keys
        except (httpx.HTTPError, httpx.InvalidURL, ValueError, jwt.PyJWTError) as error:
            self._failure = type(error).__name__
            logger.warning("public keys not fetched (%s)", self._failure)
            return
        self._keys = {k.key_id: k for k in keys if k.key_type == "RSA" and k.key_id}
        self._fetched_at = now
        self._failure = None

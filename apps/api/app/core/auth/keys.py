from __future__ import annotations

import secrets
from dataclasses import dataclass
from typing import TYPE_CHECKING

if TYPE_CHECKING:
    from app.core.config import Settings


@dataclass(frozen=True)
class AuthKeys:
    """Resolved authentication secrets for the application."""

    access: bytes
    refresh: bytes
    code_hash: bytes


def resolve_auth_keys(settings: Settings) -> AuthKeys:
    """Resolve authentication keys from settings.

    Production: all three fields must be present and access != refresh.
    Local: missing fields are generated randomly (valid for one process lifetime).
    """
    access_raw = settings.jwt_access_secret
    refresh_raw = settings.jwt_refresh_secret
    code_hash_raw = settings.auth_hash_secret

    if settings.is_production:
        missing = []
        if access_raw is None:
            missing.append("JWT_ACCESS_SECRET")
        if refresh_raw is None:
            missing.append("JWT_REFRESH_SECRET")
        if code_hash_raw is None:
            missing.append("AUTH_HASH_SECRET")
        if missing:
            raise RuntimeError("Missing required secrets in production: " + ", ".join(missing))
        # All fields present (narrowing for type checker)
        assert access_raw is not None
        assert refresh_raw is not None
        assert code_hash_raw is not None
        access = access_raw.get_secret_value().encode()
        refresh = refresh_raw.get_secret_value().encode()
        if access == refresh:
            raise RuntimeError("JWT_ACCESS_SECRET and JWT_REFRESH_SECRET must be different")
        code_hash = code_hash_raw.get_secret_value().encode()
        return AuthKeys(access=access, refresh=refresh, code_hash=code_hash)

    # Local mode: use provided values or generate random 32-byte secrets
    access = access_raw.get_secret_value().encode() if access_raw else secrets.token_bytes(32)
    refresh = refresh_raw.get_secret_value().encode() if refresh_raw else secrets.token_bytes(32)
    code_hash = (
        code_hash_raw.get_secret_value().encode() if code_hash_raw else secrets.token_bytes(32)
    )

    # Still enforce the invariant that access != refresh when both are explicitly provided
    if access_raw is not None and refresh_raw is not None and access == refresh:
        raise RuntimeError("JWT_ACCESS_SECRET and JWT_REFRESH_SECRET must be different")

    return AuthKeys(access=access, refresh=refresh, code_hash=code_hash)

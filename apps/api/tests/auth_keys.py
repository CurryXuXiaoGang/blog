"""Self-signed RSA keys and tokens that stand in for the login service in tests."""

from __future__ import annotations

import json
import time
from typing import Any

import jwt
from cryptography.hazmat.primitives.asymmetric import rsa

ISSUER = "https://curryxu.com"


def make_keypair(kid: str) -> tuple[rsa.RSAPrivateKey, dict[str, Any]]:
    """A private key and the public JWK the login service would publish for it."""
    private_key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    jwk = json.loads(jwt.algorithms.RSAAlgorithm.to_jwk(private_key.public_key()))
    return private_key, {**jwk, "kid": kid, "alg": "RS256", "use": "sig"}


def claims(**overrides: Any) -> dict[str, Any]:
    """The claims of an acceptable token; an override of ``...`` leaves that claim out."""
    now = int(time.time())
    merged: dict[str, Any] = {
        "iss": ISSUER,
        "aud": "curryxu",
        "sub": "1001",
        "iat": now,
        "exp": now + 900,
        "amr": ["pwd", "otp", "mfa"],
        **overrides,
    }
    return {name: value for name, value in merged.items() if value is not ...}


def sign(private_key: rsa.RSAPrivateKey, kid: str | None, **overrides: Any) -> str:
    headers = {} if kid is None else {"kid": kid}
    return jwt.encode(claims(**overrides), private_key, algorithm="RS256", headers=headers)


def jwks(*keys: dict[str, Any]) -> dict[str, Any]:
    return {"keys": list(keys)}

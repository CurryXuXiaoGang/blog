from __future__ import annotations

import asyncio

from argon2 import PasswordHasher as _Argon2PasswordHasher
from argon2.exceptions import VerifyMismatchError

PASSWORD_MIN_LENGTH = 8
PASSWORD_MAX_LENGTH = 64


def password_rule_error(password: str) -> str | None:
    """Return an error message if *password* violates the rules, else ``None``.

    Rules checked in order:
    1. At least ``PASSWORD_MIN_LENGTH`` characters (Unicode code-point count).
    2. At most ``PASSWORD_MAX_LENGTH`` characters.
    3. Must contain at least one ASCII letter ``[A-Za-z]`` AND one ASCII digit ``[0-9]``.
    """
    length = len(password)
    if length < PASSWORD_MIN_LENGTH:
        return "密码至少需要 8 位"
    if length > PASSWORD_MAX_LENGTH:
        return "密码最多 64 位"
    has_letter = any(("A" <= c <= "Z") or ("a" <= c <= "z") for c in password)
    has_digit = any("0" <= c <= "9" for c in password)
    if not (has_letter and has_digit):
        return "密码需要同时包含字母和数字"
    return None


class PasswordHasher:
    """Wrapper around ``argon2.PasswordHasher`` that runs off the event loop.

    All three methods delegate to ``asyncio.to_thread`` so the CPU-bound argon2
    computation never blocks the async event loop (arch.md §4).
    """

    def __init__(self) -> None:
        self._hasher = _Argon2PasswordHasher()

    async def hash(self, password: str) -> str:
        """Hash *password* with argon2id and return the encoded string."""
        return await asyncio.to_thread(self._hasher.hash, password)

    async def verify(self, password: str, stored_hash: str) -> bool:
        """Return ``True`` if *password* matches *stored_hash*, ``False`` otherwise."""
        try:
            return await asyncio.to_thread(self._hasher.verify, stored_hash, password)
        except VerifyMismatchError:
            return False

    async def burn(self, password: str) -> None:
        """Perform a dummy hash to avoid timing side-channels (e.g. unknown user)."""
        await asyncio.to_thread(self._hasher.hash, password)


def get_hasher() -> PasswordHasher:
    """FastAPI dependency that returns a ``PasswordHasher`` instance."""
    return PasswordHasher()

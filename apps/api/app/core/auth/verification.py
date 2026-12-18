from __future__ import annotations

import hashlib
import hmac
import secrets
from datetime import datetime

CODE_TTL_SECONDS: int = 600
COOLDOWN_SECONDS: int = 60
HOURLY_LIMIT: int = 5
MAX_ATTEMPTS: int = 5
RETENTION_SECONDS: int = 86400


def cooldown_remaining_seconds(latest_created_at: datetime | None, now: datetime) -> int:
    """Return seconds left in the per-email cooldown, or 0 if the cooldown has expired."""
    if latest_created_at is None:
        return 0
    elapsed = (now - latest_created_at).total_seconds()
    remaining = COOLDOWN_SECONDS - elapsed
    return max(0, int(remaining))


def hourly_wait_seconds(recent_created_at_desc: list[datetime], now: datetime) -> int:
    """Return how many seconds until the hourly window reopens.

    ``recent_created_at_desc`` is the most-recent ``HOURLY_LIMIT`` timestamps in
    descending order.  When fewer than ``HOURLY_LIMIT`` records exist, there is no
    wait (returns 0).  When exactly ``HOURLY_LIMIT`` records exist, the wait is
    computed from the earliest (last) record: how much longer until an hour has
    passed since it was created.
    """
    if len(recent_created_at_desc) < HOURLY_LIMIT:
        return 0
    earliest = recent_created_at_desc[-1]
    hour_elapsed = (now - earliest).total_seconds()
    wait = 3600 - hour_elapsed
    return max(0, int(wait))


def hash_code(email: str, purpose: str, code: str, key: bytes) -> str:
    """Return ``HMAC-SHA256(key, 'code:<purpose>:<email>:<code>')`` as hex."""
    msg = f"code:{purpose}:{email}:{code}".encode()
    return hmac.new(key, msg, hashlib.sha256).hexdigest()


def generate_code() -> str:
    """Return a cryptographically random 6-digit verification code (zero-padded)."""
    return str(secrets.randbelow(1_000_000)).zfill(6)

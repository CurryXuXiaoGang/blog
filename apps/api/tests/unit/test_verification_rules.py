from __future__ import annotations

import re
from datetime import UTC, datetime

from app.core.auth.verification import (
    COOLDOWN_SECONDS,
    HOURLY_LIMIT,
    cooldown_remaining_seconds,
    generate_code,
    hash_code,
    hourly_wait_seconds,
)


def _dt(offset_seconds: float = 0) -> datetime:
    base = datetime(2026, 12, 14, 8, 0, 5, tzinfo=UTC)
    from datetime import timedelta

    return base + timedelta(seconds=offset_seconds)


# ---------------------------------------------------------------------------
# cooldown_remaining_seconds
# ---------------------------------------------------------------------------


def test_cooldown_remaining_seconds__20s_later_is_40() -> None:
    latest = _dt(0)
    now = _dt(20)
    assert cooldown_remaining_seconds(latest, now) == 40


def test_cooldown_remaining_seconds__61s_later_is_0() -> None:
    latest = _dt(0)
    now = _dt(61)
    assert cooldown_remaining_seconds(latest, now) == 0


def test_cooldown_remaining_seconds__no_record_is_0() -> None:
    assert cooldown_remaining_seconds(None, _dt(0)) == 0


# ---------------------------------------------------------------------------
# hourly_wait_seconds
# ---------------------------------------------------------------------------


def test_hourly_wait_seconds__5_records_earliest_305s_ago_is_3295() -> None:
    now = _dt(305)
    # 5 records in DESC order: most recent first, oldest last
    records_desc = [
        _dt(244),  # 61 seconds ago (305-244)
        _dt(183),
        _dt(122),
        _dt(61),
        _dt(0),  # 305 seconds ago — this is the earliest
    ]
    assert len(records_desc) == HOURLY_LIMIT
    result = hourly_wait_seconds(records_desc, now)
    assert result == 3295  # 3600 - 305 = 3295


def test_hourly_wait_seconds__4_records_is_0() -> None:
    now = _dt(305)
    records_desc = [_dt(244), _dt(183), _dt(122), _dt(61)]
    assert len(records_desc) == HOURLY_LIMIT - 1
    assert hourly_wait_seconds(records_desc, now) == 0


def test_hourly_wait_seconds__empty_is_0() -> None:
    assert hourly_wait_seconds([], _dt(0)) == 0


# ---------------------------------------------------------------------------
# hash_code
# ---------------------------------------------------------------------------


def test_hash_code__different_email_gives_different_hash() -> None:
    key = b"test-key"
    h1 = hash_code("alice@example.com", "register", "123456", key)
    h2 = hash_code("bob@example.com", "register", "123456", key)
    assert h1 != h2


def test_hash_code__different_purpose_gives_different_hash() -> None:
    key = b"test-key"
    h1 = hash_code("alice@example.com", "register", "123456", key)
    h2 = hash_code("alice@example.com", "reset", "123456", key)
    assert h1 != h2


def test_hash_code__different_code_gives_different_hash() -> None:
    key = b"test-key"
    h1 = hash_code("alice@example.com", "register", "123456", key)
    h2 = hash_code("alice@example.com", "register", "654321", key)
    assert h1 != h2


def test_hash_code__deterministic() -> None:
    key = b"test-key"
    h1 = hash_code("alice@example.com", "register", "123456", key)
    h2 = hash_code("alice@example.com", "register", "123456", key)
    assert h1 == h2


# ---------------------------------------------------------------------------
# generate_code
# ---------------------------------------------------------------------------


def test_generate_code__always_6_digits() -> None:
    for _ in range(100):
        code = generate_code()
        assert re.fullmatch(r"\d{6}", code), f"Expected 6 digits, got {code!r}"


def test_generate_code__uses_cooldown_constant() -> None:
    """COOLDOWN_SECONDS must be 60 as the brief specifies."""
    assert COOLDOWN_SECONDS == 60

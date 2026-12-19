from __future__ import annotations

import pytest

from app.core.auth.emails import normalize_email, try_normalize_email
from app.core.errors import BadRequestError


def test_normalize_email__trim_and_lowercase() -> None:
    assert normalize_email("  ALICE@Example.com ") == "alice@example.com"


def test_normalize_email__at_only_raises() -> None:
    with pytest.raises(BadRequestError, match="邮箱格式不正确"):
        normalize_email("alice@")


def test_normalize_email__empty_raises() -> None:
    with pytest.raises(BadRequestError, match="邮箱格式不正确"):
        normalize_email("")


def test_normalize_email__255_chars_raises() -> None:
    # 64 local + @ + 63.63.62 domain = 255 chars total (each label ≤ 63)
    email_255 = "a" * 64 + "@" + "b" * 63 + "." + "c" * 63 + "." + "d" * 62
    assert len(email_255) == 255
    with pytest.raises(BadRequestError, match="邮箱格式不正确"):
        normalize_email(email_255)


def test_try_normalize_email__valid() -> None:
    assert try_normalize_email("  ALICE@Example.com ") == "alice@example.com"


def test_try_normalize_email__invalid_returns_none() -> None:
    assert try_normalize_email("alice@") is None
    assert try_normalize_email("") is None

from __future__ import annotations

from email_validator import EmailNotValidError, validate_email

from app.core.errors import BadRequestError


def normalize_email(raw: str) -> str:
    """Strip, lowercase and validate *raw*.

    Raises ``BadRequestError("邮箱格式不正确")`` if the value is empty,
    longer than 254 characters, or fails RFC syntax validation.
    """
    value = raw.strip().lower()
    if not value or len(value) > 254:
        raise BadRequestError("邮箱格式不正确")
    try:
        validate_email(value, check_deliverability=False)
    except EmailNotValidError:
        raise BadRequestError("邮箱格式不正确") from None
    return value


def try_normalize_email(raw: str) -> str | None:
    """Like ``normalize_email`` but returns ``None`` instead of raising."""
    try:
        return normalize_email(raw)
    except BadRequestError:
        return None

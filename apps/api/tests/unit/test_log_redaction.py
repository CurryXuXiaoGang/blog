from __future__ import annotations

import io
import logging

from app.core.log_redaction import RedactingFilter, redact


def test_接口日志不含凭据__脱敏过滤器() -> None:
    output = io.StringIO()
    handler = logging.StreamHandler(output)
    handler.addFilter(RedactingFilter())
    logger = logging.getLogger("test_redaction_unit")
    logger.addHandler(handler)
    logger.setLevel(logging.DEBUG)

    try:
        logger.info("user alice@example.com logged in with password=S3cret-pass1")
        logger.info('{"code": "123456", "password": "S3cret-pass1"}')
        logger.info("token: eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.c2ln")
        try:
            raise ValueError("user alice@example.com failed")
        except ValueError:
            logger.exception("error processing alice@example.com")
        logger.info("user action", extra={"password": "S3cret-pass1"})

        output_text = output.getvalue()

        assert "alice@example.com" not in output_text
        assert "S3cret-pass1" not in output_text
        assert "123456" not in output_text
        assert "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.c2ln" not in output_text
        assert "ValueError" in output_text
    finally:
        logger.removeHandler(handler)


_ARGON2_HASH = (
    "$argon2id$v=19$m=65536,t=3,p=4$AWBU62MvW830PyAqEOs8Sw$"
    "WpnRlnhRtZqD0/xh18NzJbkq8zKu18iwK5Vin+6JScI"
)


def test_接口日志不含凭据__脱敏过滤器遮住argon2哈希() -> None:
    output = io.StringIO()
    handler = logging.StreamHandler(output)
    handler.addFilter(RedactingFilter())
    logger = logging.getLogger("test_redaction_unit_argon2")
    logger.addHandler(handler)
    logger.setLevel(logging.DEBUG)

    try:
        logger.info("stored {'password_hash': '%s', 'nickname': 'x'}", _ARGON2_HASH)
        try:
            raise ValueError(f"insert failed for hash {_ARGON2_HASH}")
        except ValueError:
            logger.exception("unhandled error")
        logger.info("price is $5")

        output_text = output.getvalue()

        assert "$argon2" not in output_text
        assert "AWBU62MvW830PyAqEOs8Sw" not in output_text
        assert "WpnRlnhRtZqD0" not in output_text
        assert "ValueError" in output_text
        assert "price is $5" in output_text
    finally:
        logger.removeHandler(handler)


def test_登录凭据与账号编号不外泄__脱敏过滤器遮住cx_access() -> None:
    output = io.StringIO()
    handler = logging.StreamHandler(output)
    handler.setFormatter(logging.Formatter("%(message)s %(cx_access)s", defaults={"cx_access": ""}))
    handler.addFilter(RedactingFilter())
    logger = logging.getLogger("test_redaction_unit_cx_access")
    logger.addHandler(handler)
    logger.setLevel(logging.DEBUG)

    try:
        logger.info("cookie cx_access=opaque-value-one; theme=dark")
        logger.info('{"cx_access": "opaque-value-two"}')
        logger.info("user action", extra={"cx_access": "opaque-value-three"})

        output_text = output.getvalue()

        assert "opaque-value" not in output_text
        assert output_text.count("[redacted]") == 3
    finally:
        logger.removeHandler(handler)


def test_登录凭据与账号编号不外泄__去掉数据库错误的DETAIL而保留其余() -> None:
    error = (
        'psycopg.errors.UniqueViolation: duplicate key value violates "pk_readers"\n'
        "DETAIL:  Key (user_id)=(900000000789) already exists.\n"
        "\nThe above exception was the direct cause of the following exception:\n\n"
        "Traceback (most recent call last):\n"
        'IntegrityError: (UniqueViolation) duplicate key value violates "pk_readers"\n'
        "DETAIL:  Failing row contains (first\n\nsecond, 900000000789).\n"
        "[SQL: INSERT INTO readers]\n"
        "[SQL parameters hidden due to hide_parameters=True]"
    )

    assert redact(error) == (
        'psycopg.errors.UniqueViolation: duplicate key value violates "pk_readers"\n'
        "DETAIL: [redacted]\n"
        "\nThe above exception was the direct cause of the following exception:\n\n"
        "Traceback (most recent call last):\n"
        'IntegrityError: (UniqueViolation) duplicate key value violates "pk_readers"\n'
        "DETAIL: [redacted]\n"
        "[SQL: INSERT INTO readers]\n"
        "[SQL parameters hidden due to hide_parameters=True]"
    )

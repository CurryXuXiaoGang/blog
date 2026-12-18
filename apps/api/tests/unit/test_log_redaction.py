from __future__ import annotations

import io
import logging

from app.core.log_redaction import RedactingFilter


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

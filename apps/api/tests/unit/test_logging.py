import json
import logging
from datetime import datetime

import pytest

from app.core.config import Settings
from app.core.logging import setup_logging


def _make_settings() -> Settings:
    return Settings(
        _env_file=None,
        app_env="local",
        database_url="postgresql+psycopg://x:x@127.0.0.1:1/x",
    )


def test_logging__输出为单行JSON(capsys: pytest.CaptureFixture[str]) -> None:
    setup_logging(_make_settings())
    logging.getLogger("t").info("你好")
    captured = capsys.readouterr()
    lines = [line for line in captured.out.splitlines() if line.strip()]
    assert len(lines) == 1
    data = json.loads(lines[0])
    assert "timestamp" in data
    assert "level" in data
    assert "logger" in data
    assert "message" in data
    assert data["message"] == "你好"


def test_logging__timestamp字段唯一且为ISO8601(capsys: pytest.CaptureFixture[str]) -> None:
    """timestamp must appear exactly once in the raw JSON line and be ISO-8601 with timezone.

    Guards against having both the fmt=%(asctime)s rename path and timestamp=True active
    at the same time — in python-json-logger 4.x, timestamp=True overwrites the rename
    result, so the raw line should carry the key exactly once with a timezone-aware ISO
    value.  Prefer the ISO form (from timestamp=True) because CloudWatch and downstream
    consumers parse it; the asctime format '2026-12-17 14:03:11,123' has no timezone.
    """
    setup_logging(_make_settings())
    logging.getLogger("ts_test").info("iso-check")
    captured = capsys.readouterr()
    lines = [line for line in captured.out.splitlines() if line.strip()]
    assert len(lines) == 1
    raw = lines[0]
    # Exactly one "timestamp" key in the raw JSON text.
    assert raw.count('"timestamp"') == 1, f"unexpected raw line: {raw!r}"
    data = json.loads(raw)
    ts_value = data["timestamp"]
    assert isinstance(ts_value, str), f"timestamp must be a string, got {type(ts_value)}"
    dt = datetime.fromisoformat(ts_value)
    assert dt.tzinfo is not None, (
        f"timestamp must be timezone-aware ISO-8601 (e.g. '...+00:00'), got {ts_value!r}"
    )


def test_logging__重复调用不叠加handler(capsys: pytest.CaptureFixture[str]) -> None:
    setup_logging(_make_settings())
    count_before = len(logging.root.handlers)
    setup_logging(_make_settings())
    assert len(logging.root.handlers) == count_before
    logging.getLogger("dup").info("once")
    captured = capsys.readouterr()
    lines = [line for line in captured.out.splitlines() if line.strip()]
    assert len(lines) == 1


def test_logging__脱敏过滤器挂在JSON_handler上(capsys: pytest.CaptureFixture[str]) -> None:
    setup_logging(_make_settings())
    logger = logging.getLogger("test_redact_json")
    logger.info("user alice@example.com password=S3cret-pass1")
    try:
        raise ValueError("alice@example.com error")
    except ValueError:
        logger.exception("exception with email")
    captured = capsys.readouterr()
    assert "alice@example.com" not in captured.out
    assert "S3cret-pass1" not in captured.out
    assert "[email]" in captured.out

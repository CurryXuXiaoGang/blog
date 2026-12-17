import json
import logging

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


def test_logging__重复调用不叠加handler(capsys: pytest.CaptureFixture[str]) -> None:
    setup_logging(_make_settings())
    count_before = len(logging.root.handlers)
    setup_logging(_make_settings())
    assert len(logging.root.handlers) == count_before
    logging.getLogger("dup").info("once")
    captured = capsys.readouterr()
    lines = [line for line in captured.out.splitlines() if line.strip()]
    assert len(lines) == 1

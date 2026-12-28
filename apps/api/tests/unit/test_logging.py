import json
import logging
import threading
import time
import urllib.request
from datetime import datetime

import pytest
import uvicorn

from app.core.config import Settings
from app.core.logging import setup_logging
from app.main import create_app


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


def test_logging__访问日志只记路径不记查询串(capsys: pytest.CaptureFixture[str]) -> None:
    """A real uvicorn server, so that the record is the one uvicorn itself writes."""
    app = create_app(settings=_make_settings())
    server = uvicorn.Server(uvicorn.Config(app, host="127.0.0.1", port=0, log_config=None))
    thread = threading.Thread(target=server.run)
    thread.start()
    try:
        deadline = time.monotonic() + 10
        while not server.started:
            assert time.monotonic() < deadline, "server did not start"
            time.sleep(0.01)
        port = server.servers[0].sockets[0].getsockname()[1]
        # not httpx: its own request log would put the query string into the output
        urllib.request.urlopen(f"http://127.0.0.1:{port}/healthz?x=secret", timeout=5).close()
    finally:
        server.should_exit = True
        thread.join(timeout=10)

    lines = [json.loads(line) for line in capsys.readouterr().out.splitlines() if line.strip()]
    access = [line["message"] for line in lines if line["logger"] == "uvicorn.access"]
    assert len(access) == 1
    assert '"GET /healthz HTTP/1.1" 200' in access[0]
    assert "secret" not in json.dumps(lines)

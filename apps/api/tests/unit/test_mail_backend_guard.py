from __future__ import annotations

import pytest
from pydantic import ValidationError

from app.core.config import Settings


@pytest.fixture(autouse=True)
def _clear_env(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.delenv("APP_ENV", raising=False)
    monkeypatch.delenv("MAIL_BACKEND", raising=False)


def test_mail_backend__production加console启动失败(monkeypatch: pytest.MonkeyPatch) -> None:
    with pytest.raises(ValidationError) as exc_info:
        Settings(
            _env_file=None,
            database_url="postgresql+psycopg://x:x@127.0.0.1:1/x",
            app_env="production",
            mail_backend="console",
        )
    msg = str(exc_info.value)
    assert "MAIL_BACKEND=console" in msg, f"Expected 'MAIL_BACKEND=console' in error: {msg}"
    assert "APP_ENV=production" in msg, f"Expected 'APP_ENV=production' in error: {msg}"


def test_mail_backend__缺省APP_ENV加console启动失败(monkeypatch: pytest.MonkeyPatch) -> None:
    # APP_ENV is deleted from env by autouse fixture; pydantic default is "production"
    with pytest.raises(ValidationError) as exc_info:
        Settings(
            _env_file=None,
            database_url="postgresql+psycopg://x:x@127.0.0.1:1/x",
            mail_backend="console",
        )
    msg = str(exc_info.value)
    assert "MAIL_BACKEND=console" in msg, f"Expected 'MAIL_BACKEND=console' in error: {msg}"
    assert "APP_ENV=production" in msg, f"Expected 'APP_ENV=production' in error: {msg}"


def test_mail_backend__local加console通过(monkeypatch: pytest.MonkeyPatch) -> None:
    settings = Settings(
        _env_file=None,
        database_url="postgresql+psycopg://x:x@127.0.0.1:1/x",
        app_env="local",
        mail_backend="console",
    )
    assert settings.mail_backend == "console"


def test_mail_backend__production加ses通过(monkeypatch: pytest.MonkeyPatch) -> None:
    settings = Settings(
        _env_file=None,
        database_url="postgresql+psycopg://x:x@127.0.0.1:1/x",
        app_env="production",
        mail_backend="ses",
    )
    assert settings.mail_backend == "ses"


def test_mail_backend__缺省为ses(monkeypatch: pytest.MonkeyPatch) -> None:
    settings = Settings(
        _env_file=None,
        database_url="postgresql+psycopg://x:x@127.0.0.1:1/x",
        app_env="local",
    )
    assert settings.mail_backend == "ses"


def test_mail_backend__取值非法时启动失败(monkeypatch: pytest.MonkeyPatch) -> None:
    with pytest.raises(ValidationError):
        Settings(
            _env_file=None,
            database_url="postgresql+psycopg://x:x@127.0.0.1:1/x",
            app_env="local",
            mail_backend="smtp",
        )

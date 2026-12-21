import importlib

import pytest
from pydantic import ValidationError

from app.core.config import Settings


def test_settings__缺少DATABASE_URL时启动失败(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.delenv("APP_ENV", raising=False)
    monkeypatch.delenv("DATABASE_URL", raising=False)
    with pytest.raises(ValidationError):
        Settings(_env_file=None)


def test_settings__APP_ENV缺省为production(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.delenv("APP_ENV", raising=False)
    monkeypatch.delenv("DATABASE_URL", raising=False)
    s = Settings(_env_file=None, database_url="postgresql+psycopg://x:x@127.0.0.1:1/x")
    assert s.app_env == "production"
    assert s.is_production is True


def test_settings__APP_ENV为local时通过(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.delenv("APP_ENV", raising=False)
    monkeypatch.delenv("DATABASE_URL", raising=False)
    s = Settings(
        _env_file=None, app_env="local", database_url="postgresql+psycopg://x:x@127.0.0.1:1/x"
    )
    assert s.is_production is False


@pytest.mark.parametrize("bad_value", ["prod", "staging", ""])
def test_settings__APP_ENV取值非法时启动失败(
    monkeypatch: pytest.MonkeyPatch, bad_value: str
) -> None:
    monkeypatch.delenv("APP_ENV", raising=False)
    monkeypatch.delenv("DATABASE_URL", raising=False)
    with pytest.raises(ValidationError):
        Settings(
            _env_file=None, app_env=bad_value, database_url="postgresql+psycopg://x:x@127.0.0.1:1/x"
        )


def test_settings__导入应用模块不读环境变量(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.delenv("APP_ENV", raising=False)
    monkeypatch.delenv("DATABASE_URL", raising=False)
    # importing app.main must not trigger Settings() construction at module level
    importlib.import_module("app.main")


def test_settings__忽略已删除的账号环境变量(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.delenv("APP_ENV", raising=False)
    monkeypatch.setenv("MAIL_BACKEND", "console")
    monkeypatch.setenv("AUTH_HASH_SECRET", "x")
    monkeypatch.setenv("JWT_ACCESS_SECRET", "x")
    monkeypatch.setenv("JWT_REFRESH_SECRET", "x")
    monkeypatch.setenv("SES_REGION", "eu-west-1")
    monkeypatch.setenv("TRUSTED_PROXY_HOPS", "3")
    s = Settings(_env_file=None, database_url="postgresql+psycopg://x:x@127.0.0.1:1/x")
    assert s.app_env == "production"
    assert not hasattr(s, "mail_backend")
    assert not hasattr(s, "trusted_proxy_hops")

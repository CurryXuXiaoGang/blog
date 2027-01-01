import importlib

import pytest
from pydantic import ValidationError
from sqlalchemy import make_url

from app.core.config import Settings

DB_ENV_NAMES = (
    "DATABASE_URL",
    "DB_HOST",
    "DB_PORT",
    "DB_NAME",
    "DB_USER",
    "DB_PASSWORD",
    "DB_SSLMODE",
    "DB_SSLROOTCERT",
)


@pytest.fixture(autouse=True)
def _no_database_env(monkeypatch: pytest.MonkeyPatch) -> None:
    for name in DB_ENV_NAMES:
        monkeypatch.delenv(name, raising=False)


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


def test_config__设了DB_HOST用分项并校验证书(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("DATABASE_URL", "postgresql+psycopg://other:other@127.0.0.1:1/other")
    monkeypatch.setenv("DB_HOST", "db.example.test")
    monkeypatch.setenv("DB_NAME", "blog")
    monkeypatch.setenv("DB_USER", "blog_app")
    monkeypatch.setenv("DB_PASSWORD", "not-a-real-password")

    url = make_url(Settings(_env_file=None).sqlalchemy_url())

    assert url.drivername == "postgresql+psycopg"
    assert url.host == "db.example.test"
    assert url.port == 5432
    assert url.database == "blog"
    assert url.username == "blog_app"
    assert url.password == "not-a-real-password"
    assert url.query["sslmode"] == "verify-full"
    assert url.query["sslrootcert"] == "/app/certs/rds-ap-southeast-1-bundle.pem"


def test_config__密码含特殊字符仍原样() -> None:
    s = Settings(
        _env_file=None,
        db_host="db.example.test",
        db_name="blog",
        db_user="blog_app",
        db_password="p@ss:/%w",
    )
    assert make_url(s.sqlalchemy_url()).password == "p@ss:/%w"


def test_config__只给DATABASE_URL时原样使用() -> None:
    database_url = "postgresql+psycopg://x:p%40ss@127.0.0.1:1/x"
    s = Settings(_env_file=None, database_url=database_url)
    assert s.sqlalchemy_url() == database_url


def test_后端只经校验证书的加密连接访问线上数据库__配置不全时的报错不含密码() -> None:
    with pytest.raises(ValidationError) as incomplete:
        Settings(
            _env_file=None,
            db_host="db.example.test",
            db_user="blog_app",
            db_password="not-a-real-password",
        )
    assert "DB_NAME" in str(incomplete.value)
    assert "not-a-real-password" not in str(incomplete.value)

    with pytest.raises(ValidationError) as nothing:
        Settings(_env_file=None)
    assert "DATABASE_URL" in str(nothing.value)
    assert "DB_HOST" in str(nothing.value)


@pytest.mark.parametrize("field", ["cors_allow_origin", "public_site_url"])
@pytest.mark.parametrize(
    "bad_value",
    [
        "*",
        "https://*.curryxu.com",
        "https://curryxu.com/x",
        "https://curryxu.com/",
        "https://curryxu.com?x",
        "https://curryxu.com#frag",
        "https://user@curryxu.com",
        "https://curryxu.com:abc",
        "https://:80",
        "https://curryxu.com\\x",
        "https://curryxu.com,b",
    ],
)
def test_列表接口跨站读取__通配来源被拒绝(field: str, bad_value: str) -> None:
    with pytest.raises(ValidationError) as rejected:
        Settings.model_validate(
            {"database_url": "postgresql+psycopg://x:x@127.0.0.1:1/x", field: bad_value}
        )
    # the pattern itself must reject it, not merely an unknown field name
    errors = [(e["loc"], e["type"]) for e in rejected.value.errors()]
    assert errors == [((field,), "string_pattern_mismatch")]
    assert field in str(rejected.value)


@pytest.mark.parametrize(
    "origin",
    ["https://curryxu.com", "http://localhost:5174", "http://127.0.0.1:3000", "http://[::1]:3000"],
)
def test_列表接口跨站读取__主机加端口的来源可配置(origin: str) -> None:
    settings = Settings(
        database_url="postgresql+psycopg://x:x@127.0.0.1:1/x",
        cors_allow_origin=origin,
        public_site_url=origin,
    )

    assert (settings.cors_allow_origin, settings.public_site_url) == (origin, origin)


_DATABASE_URL = "postgresql+psycopg://x:x@127.0.0.1:1/x"


def test_按登录服务约定校验访问令牌__配置缺省值(monkeypatch: pytest.MonkeyPatch) -> None:
    for name in ("APP_ENV", "AUTH_SERVICE_URL", "AUTHOR_ACCOUNT_ID"):
        monkeypatch.delenv(name, raising=False)

    settings = Settings(database_url=_DATABASE_URL)

    assert settings.auth_service_url == "https://curryxu.com"
    assert settings.author_account_id is None


@pytest.mark.parametrize(
    "bad_value",
    ["https://curryxu.com/api", "https://curryxu.com/", "curryxu.com", "https://u@curryxu.com"],
)
def test_按登录服务约定校验访问令牌__登录服务地址只能是主机加端口(
    monkeypatch: pytest.MonkeyPatch, bad_value: str
) -> None:
    monkeypatch.setenv("AUTH_SERVICE_URL", bad_value)
    with pytest.raises(ValidationError) as rejected:
        Settings(app_env="local", database_url=_DATABASE_URL)
    errors = [(e["loc"], e["type"]) for e in rejected.value.errors()]
    assert errors == [(("auth_service_url",), "string_pattern_mismatch")]


def test_按登录服务约定校验访问令牌__生产环境要求https(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("AUTH_SERVICE_URL", "http://localhost:5174")
    monkeypatch.setenv("AUTHOR_ACCOUNT_ID", "90909")

    with pytest.raises(ValidationError) as rejected:
        Settings(app_env="production", database_url=_DATABASE_URL)
    assert "AUTH_SERVICE_URL" in str(rejected.value)
    assert "90909" not in str(rejected.value)

    local = Settings(app_env="local", database_url=_DATABASE_URL)
    assert local.auth_service_url == "http://localhost:5174"


def test_作者配置缺失时一律拒绝__空串视为未配置(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("AUTHOR_ACCOUNT_ID", "")

    assert Settings(database_url=_DATABASE_URL).author_account_id is None


def test_登录凭据与账号编号不外泄__配置不显示账号编号(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("AUTHOR_ACCOUNT_ID", "90909")

    settings = Settings(database_url=_DATABASE_URL)

    assert settings.author_account_id is not None
    assert settings.author_account_id.get_secret_value() == "90909"
    assert "90909" not in repr(settings)
    assert "90909" not in str(settings.model_dump())


def test_存储配置__缺省没有桶与端点(monkeypatch: pytest.MonkeyPatch) -> None:
    for name in ("MEDIA_BUCKET", "S3_ENDPOINT_URL", "AWS_REGION"):
        monkeypatch.delenv(name, raising=False)

    settings = Settings(database_url=_DATABASE_URL)

    assert (settings.media_bucket, settings.s3_endpoint_url) == (None, None)
    assert settings.aws_region == "ap-southeast-1"


def test_存储配置__从环境读取且空串视为未配置(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("MEDIA_BUCKET", "")
    monkeypatch.setenv("S3_ENDPOINT_URL", "")
    empty = Settings(database_url=_DATABASE_URL)
    assert (empty.media_bucket, empty.s3_endpoint_url) == (None, None)

    monkeypatch.setenv("MEDIA_BUCKET", "some-bucket")
    monkeypatch.setenv("S3_ENDPOINT_URL", "http://s3.invalid")
    given = Settings(database_url=_DATABASE_URL)
    assert (given.media_bucket, given.s3_endpoint_url) == ("some-bucket", "http://s3.invalid")


@pytest.mark.parametrize(
    ("value", "expected"), [(None, False), ("", False), ("false", False), ("true", True)]
)
def test_作者资料功能开关__默认关闭且空串视为关闭(
    monkeypatch: pytest.MonkeyPatch, value: str | None, expected: bool
) -> None:
    monkeypatch.delenv("AUTHOR_PROFILES_ENABLED", raising=False)
    if value is not None:
        monkeypatch.setenv("AUTHOR_PROFILES_ENABLED", value)

    assert Settings(database_url=_DATABASE_URL).author_profiles_enabled is expected


@pytest.mark.parametrize("opened", [False, True])
@pytest.mark.parametrize("profiles", [False, True])
@pytest.mark.parametrize("owner", [None, "some-owner"])
def test_开放写作开关__三样都有才生效(opened: bool, profiles: bool, owner: str | None) -> None:
    settings = Settings(
        database_url=_DATABASE_URL,
        open_writing_enabled=opened,
        author_profiles_enabled=profiles,
        author_account_id=owner,
    )

    assert settings.open_writing is (opened and profiles and owner is not None)


@pytest.mark.parametrize(
    ("value", "expected"), [(None, False), ("", False), ("false", False), ("true", True)]
)
def test_开放写作开关__默认关闭且空串视为关闭(
    monkeypatch: pytest.MonkeyPatch, value: str | None, expected: bool
) -> None:
    monkeypatch.delenv("OPEN_WRITING_ENABLED", raising=False)
    if value is not None:
        monkeypatch.setenv("OPEN_WRITING_ENABLED", value)

    assert Settings(database_url=_DATABASE_URL).open_writing_enabled is expected

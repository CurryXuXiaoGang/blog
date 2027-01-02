from __future__ import annotations

from functools import lru_cache
from typing import Literal

from pydantic import Field, SecretStr, field_validator, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict
from sqlalchemy import URL

# scheme://host[:port] only; the host is a name, an IPv4 address or a bracketed IPv6 address
_ORIGIN_PATTERN = r"^https?://(\[[0-9A-Fa-f:]+\]|[A-Za-z0-9.-]+)(:[0-9]{1,5})?$"


class Settings(BaseSettings):
    app_env: Literal["local", "production"] = "production"
    # database: the split DB_* variables when DB_HOST is set, otherwise DATABASE_URL
    database_url: str | None = None
    db_host: str | None = None
    db_port: int = 5432
    db_name: str | None = None
    db_user: str | None = None
    db_password: SecretStr | None = None
    db_sslmode: str = "verify-full"
    db_sslrootcert: str = "/app/certs/rds-ap-southeast-1-bundle.pem"
    log_level: Literal["DEBUG", "INFO", "WARNING", "ERROR", "CRITICAL"] = "INFO"
    # the one other origin allowed to read the public post list
    cors_allow_origin: str = Field("https://curryxu.com", pattern=_ORIGIN_PATTERN)
    public_site_url: str = Field("https://blog.curryxu.com", pattern=_ORIGIN_PATTERN)
    # the login service: issuer of the access tokens and source of its public keys
    auth_service_url: str = Field("https://curryxu.com", pattern=_ORIGIN_PATTERN)
    # the site owner's account; unset means nobody may write
    author_account_id: SecretStr | None = None
    # bylines, author pages and profile editing; off until the privacy policy covers them
    author_profiles_enabled: bool = False
    # whoever is signed in may start writing; read `open_writing`, not this
    open_writing_enabled: bool = False
    # image storage: no bucket means uploads are unavailable. The endpoint is for local stand-ins
    # only; without it boto3 talks to AWS, which only production may do (core/storage.py)
    media_bucket: str | None = None
    s3_endpoint_url: str | None = None
    aws_region: str = "ap-southeast-1"
    # off, the view count endpoints answer 404 and nothing is done with a reader's address;
    # it stays off until the privacy policy that covers it is in force (post-views D30)
    view_count_enabled: bool = False
    # off, the like and favorite endpoints answer 404 before anything looks at the reader; it
    # stays off until the owner agrees to turn it on
    reactions_enabled: bool = False
    # following authors; off until the privacy policy covers it and the owner agrees
    author_follows_enabled: bool = False

    # do not read .env files; configuration comes only from environment variables
    # hide_input_in_errors keeps the password and account id out of startup validation errors
    model_config = SettingsConfigDict(env_file=None, hide_input_in_errors=True)

    @field_validator("author_account_id", "media_bucket", "s3_endpoint_url", mode="before")
    @classmethod
    def _empty_is_unset(cls, value: object) -> object:
        return None if value == "" else value

    @field_validator(
        "author_profiles_enabled", "author_follows_enabled", "open_writing_enabled", mode="before"
    )
    @classmethod
    def _empty_is_off(cls, value: object) -> object:
        return False if value == "" else value

    @model_validator(mode="after")
    def _check_auth_service_url(self) -> Settings:
        if self.is_production and not self.auth_service_url.startswith("https://"):
            raise ValueError("AUTH_SERVICE_URL must use https in production")
        return self

    @model_validator(mode="after")
    def _check_database_config(self) -> Settings:
        if self.db_host:
            required = {
                "DB_NAME": self.db_name,
                "DB_USER": self.db_user,
                "DB_PASSWORD": self.db_password,
            }
            missing = [name for name, value in required.items() if not value]
            if missing:
                raise ValueError(f"DB_HOST is set but missing: {', '.join(missing)}")
        elif not self.database_url:
            raise ValueError("database is not configured: set DB_HOST or DATABASE_URL")
        return self

    def sqlalchemy_url(self) -> str:
        """Database URL including the password; never log it."""
        if not self.db_host:
            assert self.database_url  # guaranteed by _check_database_config
            return self.database_url
        assert self.db_password  # guaranteed by _check_database_config
        return URL.create(
            "postgresql+psycopg",
            username=self.db_user,
            password=self.db_password.get_secret_value(),
            host=self.db_host,
            port=self.db_port,
            database=self.db_name,
            query={"sslmode": self.db_sslmode, "sslrootcert": self.db_sslrootcert},
        ).render_as_string(hide_password=False)

    @property
    def follows_on(self) -> bool:
        # without bylines there is nobody to follow
        return self.author_follows_enabled and self.author_profiles_enabled

    @property
    def open_writing(self) -> bool:
        # without profiles a writer's post would carry no byline; without a configured owner the
        # owner would be taken for just another writer
        return (
            self.open_writing_enabled
            and self.author_profiles_enabled
            and self.author_account_id is not None
        )

    @property
    def is_production(self) -> bool:
        return self.app_env == "production"


@lru_cache
def get_settings() -> Settings:
    return Settings()

from __future__ import annotations

from functools import lru_cache
from typing import Literal

from pydantic import Field, SecretStr, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    app_env: Literal["local", "production"] = "production"
    database_url: str
    log_level: Literal["DEBUG", "INFO", "WARNING", "ERROR", "CRITICAL"] = "INFO"

    # Reverse-proxy trust: how many rightmost X-Forwarded-For hops to trust.
    trusted_proxy_hops: int = Field(default=1, ge=1)

    # Authentication secrets — all optional so non-auth code paths can build Settings
    # without providing them; resolve_auth_keys enforces them in production.
    auth_hash_secret: SecretStr | None = None
    jwt_access_secret: SecretStr | None = None
    jwt_refresh_secret: SecretStr | None = None

    # JWT token lifetimes
    jwt_access_ttl_seconds: int = 7200
    jwt_refresh_ttl_seconds: int = 2592000

    # Email settings
    mail_backend: Literal["ses", "console"] = "ses"
    ses_region: str = "ap-southeast-1"
    ses_from_address: str = "no-reply@curryxu.com"

    # do not read .env files; configuration comes only from environment variables
    model_config = SettingsConfigDict(env_file=None)

    @property
    def is_production(self) -> bool:
        return self.app_env == "production"

    @model_validator(mode="after")
    def _guard_mail_backend(self) -> Settings:
        if self.is_production and self.mail_backend == "console":
            raise ValueError("MAIL_BACKEND=console is not allowed when APP_ENV=production")
        return self


@lru_cache
def get_settings() -> Settings:
    return Settings()

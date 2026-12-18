from __future__ import annotations

from functools import lru_cache
from typing import Literal

from pydantic import Field, SecretStr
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

    # do not read .env files; configuration comes only from environment variables
    model_config = SettingsConfigDict(env_file=None)

    @property
    def is_production(self) -> bool:
        return self.app_env == "production"


@lru_cache
def get_settings() -> Settings:
    return Settings()

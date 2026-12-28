from __future__ import annotations

import pytest
from testcontainers.community.postgres import PostgresContainer

POSTGRES_IMAGE = "postgres:16.16"


def start_postgres() -> tuple[PostgresContainer, str]:
    """Start a PostgreSQL testcontainer.

    Calls pytest.fail (not pytest.skip) when Docker is unavailable so that
    "all integration tests green" cannot silently hide the absence of Docker.
    """
    try:
        container = PostgresContainer(POSTGRES_IMAGE)
        container.start()
        url: str = container.get_connection_url()
        # testcontainers returns postgresql+psycopg2://; replace for async psycopg3 driver
        url = url.replace("postgresql+psycopg2://", "postgresql+psycopg://")
        return container, url
    except Exception as exc:
        pytest.fail(f"需要 Docker 运行时: {exc}")

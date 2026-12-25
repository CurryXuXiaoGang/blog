import pytest
from httpx import ASGITransport, AsyncClient

from app.core.config import Settings
from app.main import create_app


@pytest.mark.asyncio
async def test_healthz__返回200且带no_store且不连数据库() -> None:
    # database_url points to a closed port — proves no connection is attempted
    settings = Settings(
        _env_file=None,
        app_env="local",
        database_url="postgresql+psycopg://x:x@127.0.0.1:1/x",
    )
    app = create_app(settings)
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        response = await client.get("/healthz")
    assert response.status_code == 200
    assert response.json() == {"status": "ok"}
    assert response.headers.get("cache-control") == "no-store"

from __future__ import annotations

from collections.abc import AsyncGenerator

import pytest
from fastapi import APIRouter, FastAPI
from httpx import ASGITransport, AsyncClient
from pydantic import BaseModel

from app.core.config import Settings
from app.core.db.session import create_session_factory, dispose_session_factory
from app.core.errors import DomainError, TooManyRequestsError, UnauthorizedError
from app.main import create_app


def _make_settings() -> Settings:
    return Settings(
        _env_file=None,
        app_env="local",
        database_url="postgresql+psycopg://x:x@127.0.0.1:1/x",
    )


class _ValidateBody(BaseModel):
    email: str
    password: str


_probe_router = APIRouter()


@_probe_router.get("/probe/business")
async def _probe_business() -> None:
    raise UnauthorizedError("邮箱或密码错误")


@_probe_router.post("/probe/validate")
async def _probe_validate(body: _ValidateBody) -> None:
    pass


@_probe_router.get("/probe/limited")
async def _probe_limited() -> None:
    raise TooManyRequestsError("操作太频繁，请稍后再试", 17)


@_probe_router.get("/probe/boom")
async def _probe_boom() -> None:
    raise RuntimeError("SELECT * FROM users host=db.internal")  # noqa: S608


@pytest.fixture
def _app() -> FastAPI:
    settings = _make_settings()
    app = create_app(settings)
    app.include_router(_probe_router)
    return app


@pytest.fixture
async def client(_app: FastAPI) -> AsyncGenerator[AsyncClient]:
    async with AsyncClient(
        transport=ASGITransport(app=_app, raise_app_exceptions=False),
        base_url="http://test",
    ) as ac:
        yield ac


async def test_接口错误格式__业务错误(client: AsyncClient) -> None:
    r = await client.get("/probe/business")
    assert r.headers["content-type"].startswith("application/problem+json")
    data = r.json()
    assert r.status_code == 401
    assert data["status"] == 401
    assert data["statusCode"] == 401
    assert data["title"] == "Unauthorized"
    assert data["error"] == "Unauthorized"
    assert data["message"] == "邮箱或密码错误"
    assert data["detail"] == "邮箱或密码错误"


async def test_接口错误格式__输入校验失败(client: AsyncClient) -> None:
    r1 = await client.post("/probe/validate", json={"email": "alice@example.com", "code": "123456"})
    assert r1.status_code == 400
    data1 = r1.json()
    assert isinstance(data1["message"], list)
    assert len(data1["message"]) > 0

    r2 = await client.post("/probe/validate", json={"email": 123, "password": "x"})
    assert r2.status_code == 400
    data2 = r2.json()
    assert isinstance(data2["message"], list)
    assert len(data2["message"]) > 0


async def test_接口错误格式__限流错误带重试秒数(client: AsyncClient) -> None:
    r = await client.get("/probe/limited")
    assert r.status_code == 429
    data = r.json()
    assert data["retryAfterSeconds"] == 17
    assert isinstance(data["retryAfterSeconds"], int)
    assert r.headers["retry-after"] == "17"


async def test_接口错误格式__未预期的服务端错误(client: AsyncClient) -> None:
    r = await client.get("/probe/boom")
    assert r.status_code == 500
    data = r.json()
    assert data["message"] == "Internal server error"
    body_str = r.text
    assert "Traceback" not in body_str
    assert "SELECT" not in body_str
    assert "db.internal" not in body_str
    for header_val in r.headers.values():
        assert "Traceback" not in header_val
        assert "SELECT" not in header_val
        assert "db.internal" not in header_val


def test_domain_error__子类缺少status_code时报错() -> None:
    """DomainError subclass without status_code must fail at class-definition time."""
    with pytest.raises(TypeError):

        class _Broken(DomainError):
            pass


def test_domain_error__直接实例化基类时报错() -> None:
    """Raising DomainError directly (not a subclass) must raise TypeError immediately."""
    with pytest.raises(TypeError):
        DomainError("msg")


async def test_接口错误格式__既有的readyz不受影响() -> None:
    settings = _make_settings()
    app = create_app(settings)
    app.include_router(_probe_router)
    factory = create_session_factory(settings)
    app.state.session_factory = factory
    try:
        async with AsyncClient(
            transport=ASGITransport(app=app, raise_app_exceptions=False),
            base_url="http://test",
        ) as ac:
            r = await ac.get("/readyz")
        assert r.status_code == 503
        assert r.headers["cache-control"] == "no-store"
        data = r.json()
        assert data["status"] == 503
        assert "detail" in data
    finally:
        await dispose_session_factory(factory)

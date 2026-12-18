from __future__ import annotations

import itertools
from uuid import UUID, uuid4

from fastapi import FastAPI
from httpx import ASGITransport, AsyncClient, Response
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker


class Api:
    """Thin wrapper around httpx AsyncClient for integration tests.

    ``source`` controls the ``X-Forwarded-For`` header:
    - ``None`` (default): a fresh unique IP is generated for every call.
    - ``""`` (empty string): the header is omitted entirely.
    - Any other string: used verbatim as the header value.
    """

    def __init__(self, app: FastAPI) -> None:
        self._app = app
        self._counter = itertools.count(1)

    def _build_headers(
        self,
        headers: dict[str, str] | None,
        source: str | None,
        token: str | None,
    ) -> dict[str, str]:
        result: dict[str, str] = dict(headers or {})
        if source is None:
            n = next(self._counter)
            result["x-forwarded-for"] = f"10.{(n >> 16) & 0xFF}.{(n >> 8) & 0xFF}.{n & 0xFF}"
        elif source != "":
            result["x-forwarded-for"] = source
        if token is not None:
            result["authorization"] = f"Bearer {token}"
        return result

    async def get(
        self,
        path: str,
        *,
        headers: dict[str, str] | None = None,
        source: str | None = None,
        token: str | None = None,
    ) -> Response:
        h = self._build_headers(headers, source, token)
        async with AsyncClient(
            transport=ASGITransport(app=self._app, raise_app_exceptions=False),
            base_url="http://test",
        ) as client:
            return await client.get(path, headers=h)

    async def post(
        self,
        path: str,
        *,
        json: object | None = None,
        headers: dict[str, str] | None = None,
        source: str | None = None,
        token: str | None = None,
    ) -> Response:
        h = self._build_headers(headers, source, token)
        async with AsyncClient(
            transport=ASGITransport(app=self._app, raise_app_exceptions=False),
            base_url="http://test",
        ) as client:
            return await client.post(path, json=json, headers=h)


async def create_user(
    session_factory: async_sessionmaker[AsyncSession],
    *,
    email: str,
    password_hash: str = "x",
    status: int = 1,
) -> UUID:
    """Insert a user row directly into the database and return its UUID.

    Intended for integration-test setup only — bypasses all business logic.
    """
    from app.core.auth.models import User

    user_id = uuid4()
    nickname = email.split("@")[0][:64]
    session = session_factory()
    try:
        async with session.begin():
            user = User(
                id=user_id,
                email=email,
                password_hash=password_hash,
                nickname=nickname,
                status=status,
            )
            session.add(user)
    finally:
        await session.close()
    return user_id

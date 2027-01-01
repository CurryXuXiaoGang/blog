"""The real app as a signed-in reader's browser sees it, with routes that only tests have."""

from __future__ import annotations

from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from types import EllipsisType
from typing import Annotated, Any

import httpx
from fastapi import APIRouter, Depends, FastAPI
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.auth import Identity
from app.core.db.session import get_session
from app.core.readers import (
    ReaderRoute,
    begin_write,
    ensure_reader,
    find_reader,
    refresh_nickname,
    require_reader,
)
from app.core.schemas import CamelModel
from tests.integration.admin_client import SITE, admin_client, build_app, token

# fake account ids
READER = "900000000789"
OTHER_READER = "900000000790"
PROBE = "/api/v1/me/probe"


def reader_token(sub: str = READER, **claims: object) -> str:
    """A reader's token: no second factor, so no amr. Pass nickname and nickname_rev as claims."""
    return token(mfa=False, sub=sub, **claims)


@asynccontextmanager
async def reader_client(
    postgres_url: str,
    *,
    app: FastAPI | None = None,
    cookie: str | EllipsisType | None = ...,  # ... is READER's token without a nickname
    origin: str | None = SITE,
) -> AsyncIterator[httpx.AsyncClient]:
    cookie = reader_token() if cookie is ... else cookie
    async with admin_client(postgres_url, app=app, cookie=cookie, origin=origin) as client:
        yield client


class ProbeBody(CamelModel):
    text: str


_probe = APIRouter(prefix=PROBE, route_class=ReaderRoute, dependencies=[Depends(require_reader)])
_Reader = Annotated[Identity, Depends(require_reader)]
_Session = Annotated[AsyncSession, Depends(get_session)]


@_probe.get("")
async def _probe_read(identity: _Reader, session: _Session) -> dict[str, bool]:
    return {"known": await find_reader(session, identity.sub) is not None}


@_probe.put("", status_code=204)
async def _probe_write(identity: _Reader, session: _Session) -> None:
    await begin_write(session, identity.sub)
    await ensure_reader(session, identity)
    await session.commit()


@_probe.delete("", status_code=204)
async def _probe_cancel(identity: _Reader, session: _Session) -> None:
    await begin_write(session, identity.sub)
    if reader := await find_reader(session, identity.sub):
        await refresh_nickname(session, reader, identity)
    await session.commit()


@_probe.post("", status_code=204)
async def _probe_body(body: ProbeBody) -> None:
    return None


@_probe.get("/boom")
async def _probe_boom() -> None:
    raise RuntimeError("boom")


def probe_app(postgres_url: str, **settings: Any) -> FastAPI:
    """The real app plus routes guarded and written the way those of readers are."""
    app = build_app(postgres_url, **settings)
    app.include_router(_probe)
    return app

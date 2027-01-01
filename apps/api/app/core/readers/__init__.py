"""Readers: who may call /api/v1/me/, and what is kept about an account that writes here.

Nothing here commits; the service that calls it does. A write starts with `begin_write`.
"""

from __future__ import annotations

import unicodedata
from collections.abc import Callable, Coroutine
from typing import Any

from fastapi import HTTPException, Request, Response
from fastapi.routing import APIRoute
from sqlalchemy.ext.asyncio import AsyncSession
from starlette.types import Message

from app.core.auth import Identity
from app.core.errors import ForbiddenError, PayloadTooLargeError, UnauthorizedError
from app.core.places import write_place
from app.core.quota import lock_quota
from app.core.readers import repositories
from app.core.readers.models import Reader
from app.core.readers.repositories import (
    add_deleted_account,
    erase_reader_row,
    find_reader,
    is_deleted,
    purge_deleted_accounts,
)

__all__ = [
    "MAX_BODY_BYTES",
    "Reader",
    "ReaderRoute",
    "add_deleted_account",
    "begin_write",
    "clean_nickname",
    "ensure_reader",
    "erase_reader_row",
    "find_reader",
    "is_deleted",
    "lock_account",
    "purge_deleted_accounts",
    "refresh_nickname",
    "refuse_deleted",
    "require_reader",
]

MAX_BODY_BYTES = 16384
_MAX_NICKNAME_CHARS = 40
_SAFE_METHODS = frozenset({"GET", "HEAD", "OPTIONS"})
# these make the text around a nickname run backwards; other format characters join emoji
_BIDI_CONTROLS = frozenset("\u202a\u202b\u202c\u202d\u202e\u2066\u2067\u2068\u2069")


def clean_nickname(nickname: str | None) -> str | None:
    """The nickname as it is kept and shown; None when nothing is left of it."""
    kept = "".join(
        c
        for c in nickname or ""
        # Cs: half a surrogate pair, which PostgreSQL cannot store
        if unicodedata.category(c) not in ("Cc", "Cs") and c not in _BIDI_CONTROLS
    )
    return kept.strip()[:_MAX_NICKNAME_CHARS].rstrip() or None


async def lock_account(session: AsyncSession, user_id: str) -> None:
    """Until the transaction ends, no other write or erasure of this account runs (D46)."""
    await lock_quota(session, f"reader:{user_id}")


async def begin_write(session: AsyncSession, user_id: str) -> None:
    """First in every write of an account, in the transaction that writes: takes its lock, then
    refuses an account deleted since the request was let in (D46)."""
    await lock_account(session, user_id)
    await refuse_deleted(session, user_id)


async def refuse_deleted(session: AsyncSession, user_id: str) -> None:
    """Its last tokens are still good, but the account is gone."""
    if await is_deleted(session, user_id):
        raise UnauthorizedError("请先登录", extra={"code": "unauthenticated"})


async def refresh_nickname(session: AsyncSession, reader: Reader, identity: Identity) -> None:
    """Keeps the token's nickname unless a later one is kept already; `reader`, a row of this
    session, then holds what the database does. For writes only, cancels included (D7)."""
    await repositories.update_nickname(
        session, reader.user_id, clean_nickname(identity.nickname), identity.nickname_rev
    )
    await find_reader(session, reader.user_id)


async def ensure_reader(session: AsyncSession, identity: Identity) -> Reader:
    """The account's row, added if it has none, with its nickname refreshed. For writes only, and
    not for cancels (D33)."""
    await repositories.add_reader(session, identity.sub)
    reader = await find_reader(session, identity.sub)
    if reader is None:  # only an erasure that did not take the account's lock can do this
        raise RuntimeError("the reader was erased while being written")
    await refresh_nickname(session, reader, identity)
    return reader


async def _identify(request: Request) -> Identity:
    """Who sent the request, by its origin and token; the database is not asked."""
    known: Identity | None = getattr(request.state, "reader_identity", None)
    if known is not None:
        return known
    state = request.app.state
    # the cookie reaches every subdomain's requests, so writes must come from this very site
    if (
        request.method not in _SAFE_METHODS
        and request.headers.get("origin") != state.settings.public_site_url
    ):
        raise ForbiddenError("请求来源不被允许", extra={"code": "origin_not_allowed"})
    identity: Identity = await state.token_verifier.verify(request.cookies.get("cx_access"))
    request.state.reader_identity = identity
    return identity


async def require_reader(request: Request) -> Identity:
    """Refuse the request unless a signed-in account sent it: origin, token, not deleted."""
    known: Identity | None = getattr(request.state, "reader", None)
    if known is not None:
        return known
    identity = await _identify(request)
    # a session of its own: the route's is a dependency, and those come after this
    async with request.app.state.session_factory() as session:
        await refuse_deleted(session, identity.sub)
    request.state.reader = identity
    return identity


class ReaderRoute(APIRoute):
    """Runs the guard before the body is read and gives a write its place, as `AuthorRoute` does,
    and stops reading a body that is too large."""

    def get_route_handler(self) -> Callable[[Request], Coroutine[Any, Any, Response]]:
        handler = super().get_route_handler()

        async def admitted(request: Request) -> Response:
            await require_reader(request)
            received = 0

            async def counted() -> Message:
                nonlocal received
                message = await request.receive()
                received += len(message.get("body", b""))
                if received > MAX_BODY_BYTES:
                    # FastAPI makes a 400 of any other exception raised while it reads the body
                    raise HTTPException(413, PayloadTooLargeError().message)
                return message

            return await handler(Request(request.scope, counted))

        async def guarded(request: Request) -> Response:
            if request.method in _SAFE_METHODS:
                return await admitted(request)
            async with write_place(request, (await _identify(request)).sub):
                return await admitted(request)

        return guarded

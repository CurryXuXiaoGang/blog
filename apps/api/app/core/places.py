"""The place a write holds while it is under way (update-guest-limits design D16): every write of
the authoring API and of the readers' own, except the site owner's. Both guards take it before
they first ask the database, so a write that waits for a lock takes one of few connections."""

from __future__ import annotations

import hmac
from collections.abc import AsyncGenerator
from contextlib import asynccontextmanager

from fastapi import Request

from app.core.errors import TooManyRequestsError

RETRY_SECONDS = 5


def is_site_owner(request: Request, account: str) -> bool:
    """Never without a configured owner."""
    owner = request.app.state.settings.author_account_id
    # bytes, because compare_digest rejects non-ASCII text and a claim can hold anything
    return owner is not None and hmac.compare_digest(
        account.encode(errors="surrogatepass"), owner.get_secret_value().encode()
    )


def too_fast() -> TooManyRequestsError:
    return TooManyRequestsError(
        f"操作太快，{RETRY_SECONDS} 秒后再试", RETRY_SECONDS, extra={"code": "too_fast"}
    )


@asynccontextmanager
async def write_place(request: Request, account: str) -> AsyncGenerator[None]:
    """For all of a write, unless its route calls `give_place_back`."""
    if is_site_owner(request, account):
        yield
        return
    places = request.app.state.write_places
    if not await places.enter(account):
        raise too_fast()
    request.state.write_place = account
    try:
        yield
    finally:
        try:
            # a write that was refused or changed nothing may still hold its connection, which
            # goes before the place does
            session = getattr(request.state, "db_session", None)
            if session is not None:
                await session.close()
        finally:
            give_place_back(request)


def give_place_back(request: Request) -> None:
    """For a route with a limit of its own on how many connections it takes, which may wait for
    long without one. Nothing when there is no place, or not any more."""
    account = getattr(request.state, "write_place", None)
    if account is not None:
        request.state.write_place = None
        request.app.state.write_places.leave(account)

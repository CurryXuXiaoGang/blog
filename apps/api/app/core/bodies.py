"""The body of a write, received whole before the write takes its place and asks the database
(update-guest-limits design D18): a slow connection then keeps nobody else from writing."""

from __future__ import annotations

import asyncio
from collections.abc import Awaitable, Callable

from fastapi import Request, Response
from starlette.exceptions import HTTPException
from starlette.requests import ClientDisconnect
from starlette.types import Message

from app.core.errors import PayloadTooLargeError, RequestTimeoutError
from app.core.places import is_site_owner, too_fast, write_place

# from the request's arrival; the pages give up after 10
RECEIVE_SECONDS = 15
# leaving, at most one for each account, sends far less, and is let past the places with this much
_SMALL_BYTES = 16 * 1024


async def run_write(
    request: Request,
    account: str,
    guard: Callable[[Request], Awaitable[object]],
    handler: Callable[[Request], Awaitable[Response]],
    *,
    arrived: float,
    body_limit: int | None,
) -> Response:
    """`guard` and then `handler`, in a place for writing. `body_limit` is None for a route that
    declares no body: what it is sent is not read here.

    What is wrong with the body is said only after the guard, so that who may not write is told
    that and nothing else.
    """
    if body_limit is None:
        async with write_place(request, account):
            await guard(request)
            return await handler(request)

    places = request.app.state.body_places
    counted = not is_site_owner(request, account) and not _is_small_leaving(request)
    if counted and not await places.enter(account):
        raise too_fast()
    data, failure = b"", None
    try:
        try:
            data = await _receive(request, account, arrived, body_limit)
        except (PayloadTooLargeError, RequestTimeoutError, HTTPException) as error:
            failure = error
        if failure is not None and counted:
            counted = False
            places.leave(account)
        async with write_place(request, account):
            # until here, because a body that waits for this place is still held in memory
            if counted:
                counted = False
                places.leave(account)
            await guard(request)
            if failure is not None:
                raise failure
            return await handler(Request(request.scope, _replay(request, data)))
    finally:
        if counted:
            places.leave(account)


def _is_small_leaving(request: Request) -> bool:
    length = request.headers.get("content-length", "")
    return (
        getattr(request.state, "is_leaving", False)
        and length.isdigit()
        and int(length) <= _SMALL_BYTES
    )


async def _receive(request: Request, account: str, arrived: float, limit: int) -> bytes:
    """Counted as it arrives: a chunked body announces no length."""
    chunks: list[bytes] = []
    size = 0
    # the site owner takes no place, so a slow connection of theirs is in nobody's way
    deadline = None if is_site_owner(request, account) else arrived + RECEIVE_SECONDS
    try:
        async with asyncio.timeout_at(deadline):
            async for chunk in request.stream():
                size += len(chunk)
                if size > limit:
                    raise PayloadTooLargeError
                chunks.append(chunk)
    except TimeoutError:
        raise RequestTimeoutError("网速太慢，超时了", extra={"code": "request_timeout"}) from None
    except ClientDisconnect:
        # as FastAPI answers it, to nobody
        raise HTTPException(400, "There was an error parsing the body") from None
    return b"".join(chunks)


def _replay(request: Request, data: bytes) -> Callable[[], Awaitable[Message]]:
    sent = False

    async def receive() -> Message:
        nonlocal sent
        if sent:
            return await request.receive()
        sent = True
        return {"type": "http.request", "body": data, "more_body": False}

    return receive

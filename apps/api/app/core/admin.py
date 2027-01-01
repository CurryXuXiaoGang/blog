"""Guards of the authoring API and of the site owner's: who may call them (D1 to D3). Also what
every response carries that is for one person only: of these and of the readers' own
(app.core.readers)."""

from __future__ import annotations

import asyncio
import re
from collections.abc import Callable, Coroutine
from dataclasses import dataclass
from typing import Any

from fastapi import FastAPI, Request, Response
from fastapi.routing import APIRoute
from starlette.datastructures import Headers, MutableHeaders
from starlette.routing import Match
from starlette.types import ASGIApp, Message, Receive, Scope, Send

from app.core.auth import Identity
from app.core.bodies import run_write
from app.core.errors import ForbiddenError, NotFoundError, TooManyRequestsError
from app.core.places import is_site_owner
from app.core.problem import PRIVATE_HEADERS, is_private_path, is_reader_path, problem_response
from app.core.readers import MAX_BODY_BYTES as _MAX_READER_BODY_BYTES
from app.core.readers import refuse_deleted
from app.core.writers import is_listed

_MAX_BODY_BYTES = 1024 * 1024
# the one request that carries a file; its route counts the bytes that really arrive
_UPLOAD_PATH = re.compile(r"/api/v1/admin/media/[^/]+")
_MAX_UPLOAD_BYTES = 5 * 1024 * 1024
_SAFE_METHODS = frozenset({"GET", "HEAD", "OPTIONS"})


def _forbidden(code: str, message: str) -> ForbiddenError:
    return ForbiddenError(message, extra={"code": code})


@dataclass(frozen=True)
class Writer:
    """Whose content the request may touch: an invited writer's id, or None for the site owner."""

    owner_id: str | None

    @property
    def is_owner(self) -> bool:
        return self.owner_id is None


def current_writer(request: Request) -> Writer:
    """The writer the guard admitted; only for routes behind it."""
    writer: Writer = request.state.writer
    return writer


def _check_origin(request: Request) -> None:
    """The cookie reaches every subdomain's requests, so writes must come from this very site."""
    if (
        request.method not in _SAFE_METHODS
        and request.headers.get("origin") != request.app.state.settings.public_site_url
    ):
        raise _forbidden("origin_not_allowed", "请求来源不被允许")


async def identify(request: Request) -> Identity:
    """Who sent the request, by its origin, token and second factor; the database is not asked."""
    known: Identity | None = getattr(request.state, "author_identity", None)
    if known is not None:
        return known
    _check_origin(request)
    identity: Identity = await request.app.state.token_verifier.verify(
        request.cookies.get("cx_access")
    )
    if not identity.mfa:
        raise _forbidden("mfa_required", "请先完成两步验证")
    request.state.author_identity = identity
    return identity


async def require_author(request: Request) -> None:
    """Refuse the request unless it is an author's: origin, token, second factor, account; and a
    write of anyone but the site owner beyond what a minute allows.

    Asked twice for one request, by `AuthorRoute` and as a dependency: the first answer stands.
    """
    if getattr(request.state, "is_author", False):
        return
    writer = await _writer(request, (await identify(request)).sub)
    # last, so that a request refused for any other reason is not counted
    if request.method not in _SAFE_METHODS:
        _count_write(request, writer)
    request.state.writer = writer
    request.state.is_author = True


def _count_write(request: Request, writer: Writer) -> None:
    if writer.owner_id is None:
        return
    state = request.app.state
    seconds = state.write_rate.take(writer.owner_id, state.clock())
    if seconds:
        raise TooManyRequestsError(
            f"操作太快，{seconds} 秒后再试", seconds, extra={"code": "too_fast"}
        )


async def _writer(request: Request, sub: str) -> Writer:
    """The site owner is configured; anyone else must be on the list of invited writers."""
    # without an owner nobody writes, listed or not
    if request.app.state.settings.author_account_id is None:
        raise _forbidden("not_author", "该账号不能写作")
    if is_site_owner(request, sub):
        return Writer(None)
    # looked up on every request, so a removal counts at once; a database failure propagates
    async with request.app.state.session_factory() as session:
        listed = await is_listed(session, sub)
        # after the list: the notice that marks the account also takes it off, and one that
        # commits between the two must be answered as deleted, not as unlisted
        await refuse_deleted(session, sub)
        if not listed:
            raise _forbidden("not_author", "该账号不能写作")
    return Writer(sub)


async def require_owner(request: Request) -> None:
    """Refuse the request unless it is the site owner's. Any other account gets the router's own
    answer to an address that does not exist, before anything else about the request is judged
    (design D7)."""
    if getattr(request.state, "is_site_owner", False):
        return
    cookie = request.cookies.get("cx_access")
    # the console's query token is no login, and finds nothing here (blog-admin, owner-stats)
    if cookie is None and request.headers.get("authorization", "").lower().startswith("bearer "):
        raise NotFoundError("Not Found")
    identity = await request.app.state.token_verifier.verify(cookie)
    if not is_site_owner(request, identity.sub):
        raise NotFoundError("Not Found")
    if not identity.mfa:
        raise _forbidden("mfa_required", "请先完成两步验证")
    _check_origin(request)
    request.state.is_site_owner = True


class AuthorRoute(APIRoute):
    """Runs the guard before the body is looked at: FastAPI answers an unreadable body before it
    resolves any dependency, which would tell a stranger 400 instead of 401 or 403. A write is
    received whole (app.core.bodies) and then holds a place from before the guard asks the
    database until it ends (app.core.places)."""

    def get_route_handler(self) -> Callable[[Request], Coroutine[Any, Any, Response]]:
        handler = super().get_route_handler()
        # a route that reads the request itself, as the upload does, declares none
        body_limit = None if self.body_field is None else _MAX_BODY_BYTES

        async def guarded(request: Request) -> Response:
            # by the event loop's clock, for a route that answers for how long it all took
            arrived = request.state.arrived = asyncio.get_running_loop().time()
            if request.method in _SAFE_METHODS:
                await require_author(request)
                return await handler(request)
            return await run_write(
                request,
                (await identify(request)).sub,
                require_author,
                handler,
                arrived=arrived,
                body_limit=body_limit,
            )

        return guarded


class OwnerRoute(APIRoute):
    """Runs its guard before the body is read, like `AuthorRoute`."""

    def matches(self, scope: Scope) -> tuple[Match, Scope]:
        """A method it does not serve is no match: a 405 would tell that the address exists."""
        match, child_scope = super().matches(scope)
        return (match, child_scope) if match == Match.FULL else (Match.NONE, {})

    def get_route_handler(self) -> Callable[[Request], Coroutine[Any, Any, Response]]:
        handler = super().get_route_handler()

        async def guarded(request: Request) -> Response:
            await require_owner(request)
            return await handler(request)

        return guarded


def _body_limit(method: str, path: str) -> int:
    if is_reader_path(path):
        return _MAX_READER_BODY_BYTES
    if method == "PUT" and _UPLOAD_PATH.fullmatch(path):
        return _MAX_UPLOAD_BYTES
    return _MAX_BODY_BYTES


class _PrivateResponses:
    """``private, no-store`` on every response of the authoring API and the readers' own, and no
    oversized request body."""

    def __init__(self, app: ASGIApp) -> None:
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http" or not is_private_path(scope["path"]):
            await self.app(scope, receive, send)
            return

        async def send_uncached(message: Message) -> None:
            if message["type"] == "http.response.start":
                MutableHeaders(scope=message).update(PRIVATE_HEADERS)
            await send(message)

        length = Headers(scope=scope).get("content-length", "")
        if length.isdigit() and int(length) > _body_limit(scope["method"], scope["path"]):
            await problem_response(413, "提交的内容过大")(scope, receive, send_uncached)
            return
        await self.app(scope, receive, send_uncached)


def install_private_middleware(app: FastAPI) -> None:
    app.add_middleware(_PrivateResponses)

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
from app.core.errors import DomainError, ForbiddenError, NotFoundError, TooManyRequestsError
from app.core.places import is_site_owner
from app.core.problem import PRIVATE_HEADERS, is_private_path, is_reader_path, problem_response
from app.core.readers import MAX_BODY_BYTES as _MAX_READER_BODY_BYTES
from app.core.readers import refuse_deleted
from app.core.writers import WriterRecord, find_writer

_MAX_BODY_BYTES = 1024 * 1024
# the one request that carries a file; its route counts the bytes that really arrive
_UPLOAD_PATH = re.compile(r"/api/v1/admin/media/[^/]+")
_MAX_UPLOAD_BYTES = 5 * 1024 * 1024
_SAFE_METHODS = frozenset({"GET", "HEAD", "OPTIONS"})


def _forbidden(code: str, message: str) -> ForbiddenError:
    return ForbiddenError(message, extra={"code": code})


@dataclass(frozen=True)
class Writer:
    """Whose content the request may touch: a writer's id, or None for the site owner."""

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
    """Who sent the request, by its origin and token; the database is not asked. The site owner is
    told apart first, and is the only one who needs the second factor: without it the owner is
    refused here and never goes on as just another writer."""
    known: Identity | None = getattr(request.state, "author_identity", None)
    if known is not None:
        return known
    _check_origin(request)
    identity: Identity = await request.app.state.token_verifier.verify(
        request.cookies.get("cx_access")
    )
    if is_site_owner(request, identity.sub) and not identity.mfa:
        raise _forbidden("mfa_required", "请先完成两步验证")
    request.state.author_identity = identity
    return identity


async def require_author(request: Request) -> None:
    """Refuse the request unless its account may write now: the site owner, or whoever has started
    writing, is not stopped, and finds open writing on. Also a write of anyone but the site owner
    beyond what a minute allows.

    Asked twice for one request, by `AuthorRoute` and as a dependency: the first answer stands.
    """
    if getattr(request.state, "is_author", False):
        return
    await _admit(request, _why_not_write)
    request.state.is_author = True


async def require_member(request: Request) -> None:
    """Like `require_author`, for what stays open to a writer who is stopped, or while open
    writing is off: taking their content with them, and leaving."""
    if getattr(request.state, "is_member", False):
        return
    await _admit(request, _why_not_member)
    request.state.is_member = True


type _Refusal = Callable[[Request, Identity, WriterRecord], DomainError | None]


async def _admit(request: Request, why_not: _Refusal) -> None:
    identity = await identify(request)
    if is_site_owner(request, identity.sub):
        writer = Writer(None)
    else:
        refused = why_not(request, identity, await _record(request, identity))
        if refused is not None:
            raise refused
        writer = Writer(identity.sub)
    # last, so that a request refused for any other reason is not counted
    if request.method not in _SAFE_METHODS:
        _count_write(request, writer)
    request.state.writer = writer


async def _record(request: Request, identity: Identity) -> WriterRecord:
    # without an owner nobody writes, listed or not
    if request.app.state.settings.author_account_id is None:
        raise _never_started(request, identity)
    # looked up on every request, so a stop or a removal counts at once; a database failure
    # propagates
    async with request.app.state.session_factory() as session:
        record = await find_writer(session, identity.sub)
        # after the list: the notice that marks the account also takes it off, and one that
        # commits between the two must be answered as deleted, not as unlisted
        await refuse_deleted(session, identity.sub)
    return record


def _why_not_write(
    request: Request, identity: Identity, record: WriterRecord
) -> DomainError | None:
    if record.stopped_at is not None or not record.listed:
        return _stopped_or_never_started(request, identity, record)
    if not request.app.state.settings.open_writing:
        return _forbidden("writing_paused", "写作暂时关闭")
    return None


def _why_not_member(
    request: Request, identity: Identity, record: WriterRecord
) -> DomainError | None:
    return None if record.listed else _stopped_or_never_started(request, identity, record)


def _stopped_or_never_started(
    request: Request, identity: Identity, record: WriterRecord
) -> DomainError:
    if record.stopped_at is None:
        return _never_started(request, identity)
    return ForbiddenError(
        "你的写作已被站长停掉",
        extra={
            "code": "writing_stopped",
            "params": {
                "stoppedAt": int(record.stopped_at.timestamp()),
                "canLeave": int(record.listed),
            },
        },
    )


def _never_started(request: Request, identity: Identity) -> DomainError:
    """While open writing is off, what such an account was told before there was any."""
    if request.app.state.settings.open_writing:
        return _forbidden("not_started", "先填一下笔名")
    if not identity.mfa:
        return _forbidden("mfa_required", "请先完成两步验证")
    return _forbidden("not_author", "该账号不能写作")


def _count_write(request: Request, writer: Writer) -> None:
    if writer.owner_id is None:
        return
    state = request.app.state
    seconds = state.write_rate.take(writer.owner_id, state.clock())
    if seconds:
        raise TooManyRequestsError(
            f"操作太快，{seconds} 秒后再试", seconds, extra={"code": "too_fast"}
        )


async def require_owner(request: Request) -> None:
    """Refuse the request unless it is the site owner's. Any other account gets the router's own
    answer to an address that does not exist, before anything else about the request is judged
    (design D7)."""
    if getattr(request.state, "is_site_owner", False):
        return
    identity = await request.app.state.token_verifier.verify(request.cookies.get("cx_access"))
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

    async def guard(self, request: Request) -> None:
        await require_author(request)

    def get_route_handler(self) -> Callable[[Request], Coroutine[Any, Any, Response]]:
        handler = super().get_route_handler()
        # a route that reads the request itself, as the upload does, declares none
        body_limit = None if self.body_field is None else _MAX_BODY_BYTES

        async def guarded(request: Request) -> Response:
            # by the event loop's clock, for a route that answers for how long it all took
            arrived = request.state.arrived = asyncio.get_running_loop().time()
            if request.method in _SAFE_METHODS:
                await self.guard(request)
                return await handler(request)
            return await run_write(
                request,
                (await identify(request)).sub,
                self.guard,
                handler,
                arrived=arrived,
                body_limit=body_limit,
            )

        return guarded


class MemberRoute(AuthorRoute):
    """`AuthorRoute` for what `require_member` lets in."""

    async def guard(self, request: Request) -> None:
        await require_member(request)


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

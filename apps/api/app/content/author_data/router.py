"""A writer's own data. Every route here is for the site owner and whoever has started
writing, stopped or not (app.core.admin)."""

from __future__ import annotations

from collections.abc import AsyncGenerator, Callable, Coroutine
from functools import partial
from typing import Annotated, Any
from urllib.parse import urlencode

from fastapi import APIRouter, BackgroundTasks, Depends, Request, Response
from fastapi.responses import RedirectResponse, StreamingResponse
from sqlalchemy.ext.asyncio import AsyncSession
from starlette.types import Receive, Scope, Send

from app.content.author_data import service
from app.content.author_data.schemas import LeaveInput, MyData
from app.core.admin import MemberRoute, current_writer, identify, require_member
from app.core.db.session import get_session
from app.core.errors import DomainError, TooManyRequestsError
from app.core.places import RETRY_SECONDS, is_site_owner
from app.core.problem import problem_responses

# the page of the site that offers the download
_PAGE = "/write/data"


# The address is kept in access logs, so it must not say why a person was refused: only these,
# which the page words itself, are written as they are.
_CODES_THE_PAGE_WORDS = frozenset({"export_busy", "export_limit", "export_spent"})


def _back_to_page(refused: DomainError) -> Response:
    """Only a code goes into the address; the page asks for the rest itself."""
    code = (refused.extra or {}).get("code")
    query = {"refused": code if code in _CODES_THE_PAGE_WORDS else "refused"}
    return RedirectResponse(f"{_PAGE}?{urlencode(query)}", status_code=303)


class _MyDataRoute(MemberRoute):
    """An account leaves once at a time (update-guest-limits design D16): refused before anything
    asks the database, which a dependency would be too late for."""

    def get_route_handler(self) -> Callable[[Request], Coroutine[Any, Any, Response]]:
        handler = super().get_route_handler()
        if self.path.endswith("/export"):
            # around the guard too, whose refusals would otherwise be all a browser shows
            async def downloading(request: Request) -> Response:
                try:
                    return await handler(request)
                except DomainError as refused:
                    # with a Range it is a download going on, which would save the page into the ZIP
                    accept = request.headers.get("accept", "").lower()
                    if "text/html" not in accept or "range" in request.headers:
                        raise
                    return _back_to_page(refused)

            return downloading
        if not self.path.endswith("/leave"):
            return handler

        async def leaving(request: Request) -> Response:
            account = (await identify(request)).sub
            if is_site_owner(request, account):  # told that the owner cannot leave
                return await handler(request)
            slots = request.app.state.leave_slots
            if not slots.enter(account):
                raise TooManyRequestsError(
                    "上一次退出还在处理，请稍后再试", RETRY_SECONDS, extra={"code": "leave_busy"}
                )
            request.state.is_leaving = True  # for app.core.bodies
            try:
                return await handler(request)
            finally:
                slots.leave(account)

        return leaving


my_data_router = APIRouter(
    prefix="/admin/my-data",
    route_class=_MyDataRoute,
    dependencies=[Depends(require_member)],
    responses=problem_responses(400, 401, 403, 408, 413, 429, 503),
)


class _Download(StreamingResponse):
    """Closes what it streams however the sending ends, so that a lost connection gives the
    image's bytes back at once; then calls `ended`."""

    def __init__(
        self,
        content: AsyncGenerator[bytes],
        status_code: int,
        headers: dict[str, str],
        ended: Callable[[], None],
    ) -> None:
        super().__init__(
            content,
            status_code=status_code,
            media_type="application/zip",
            headers={
                "Content-Disposition": 'attachment; filename="my-blog-content.zip"',
                "X-Content-Type-Options": "nosniff",
                **headers,
            },
        )
        self._content = content
        self._ended = ended

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        try:
            await super().__call__(scope, receive, send)
        finally:
            try:
                await self._content.aclose()
            finally:
                self._ended()


@my_data_router.get("")
async def read_my_data(
    request: Request, session: Annotated[AsyncSession, Depends(get_session)]
) -> MyData:
    state = request.app.state
    return await service.my_data(
        session,
        state.storage,
        state.export_counts,
        state.clock(),
        current_writer(request).owner_id,
        open_writing=state.settings.open_writing,
    )


async def _nothing() -> AsyncGenerator[bytes]:
    empty: tuple[bytes, ...] = ()
    for piece in empty:
        yield piece


_ZIP: dict[str, Any] = {
    "content": {"application/zip": {"schema": {"type": "string", "format": "binary"}}}
}


# a GET without an origin check, so that the browser can open it (design D15); HEAD is how a
# download manager asks for the size, and is left out of the generated client
@my_data_router.head("/export", response_class=Response, include_in_schema=False)
@my_data_router.get(
    "/export",
    response_class=Response,
    responses={200: _ZIP, 206: _ZIP, **problem_responses(416, 429)},
)
async def export_my_content(
    request: Request, session: Annotated[AsyncSession, Depends(get_session)]
) -> Response:
    state = request.app.state
    owner_id = current_writer(request).owner_id
    # taken before the content is read, and held until the answer ends (design D18); no account id
    # is empty, so the owner has places of its own
    account = owner_id or ""
    if not await state.export_places.enter(account):
        raise TooManyRequestsError(
            "同时下载的请求太多，请稍后再试", RETRY_SECONDS, extra={"code": "export_busy"}
        )
    leave = partial(state.export_places.leave, account)
    try:
        return await _export(request, session, owner_id, leave)
    except BaseException:
        leave()  # there is no answer whose end would
        raise


async def _export(
    request: Request, session: AsyncSession, owner_id: str | None, ended: Callable[[], None]
) -> Response:
    state = request.app.state
    size_only = request.method == "HEAD"
    found = await service.export_content(
        session,
        state.storage,
        state.export_memory,
        state.export_counts,
        state.clock,
        owner_id,
        size_only=size_only,
        range_header=request.headers.get("range"),
        if_range=request.headers.get("if-range"),
    )
    status, headers = 200, {"ETag": found.etag}
    if found.length is not None:
        if found.ranged:
            headers["Accept-Ranges"] = "bytes"
        headers["Content-Length"] = str(found.length)
        if found.span:
            start, end = found.span
            status = 206
            headers["Content-Range"] = f"bytes {start}-{end}/{found.length}"
            headers["Content-Length"] = str(end - start + 1)
    stream = found.stream
    if size_only:
        await stream.aclose()  # never started: nothing is read for a size
        stream = _nothing()
    return _Download(stream, status, headers, ended)


@my_data_router.post(
    "/leave", status_code=204, response_class=Response, responses=problem_responses(409)
)
async def leave_writing(
    data: LeaveInput,
    request: Request,
    session: Annotated[AsyncSession, Depends(get_session)],
    background: BackgroundTasks,
) -> None:
    owner_id = current_writer(request).owner_id
    await service.leave(session, owner_id, keep_published=data.keep_published)
    state = request.app.state
    # committed: the counts of what a writer does go (the owner cannot get here); the reader's
    # own limits stay, as the account is still there, and so does how often it started writing
    if owner_id is not None:
        state.export_counts.drop(owner_id)
        state.submit_rate.drop(owner_id)
        state.profile_rate.drop(owner_id)
    if state.storage.configured:
        # committed by now; after the answer, as many images take longer than a request may
        background.add_task(service.sweep_once, state.session_factory, state.storage, state.clock)

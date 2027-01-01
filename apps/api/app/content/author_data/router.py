"""A writer's own data. Every route here is an author's only (app.core.admin)."""

from __future__ import annotations

from collections.abc import AsyncGenerator
from typing import Annotated

from fastapi import APIRouter, BackgroundTasks, Depends, Request, Response
from fastapi.responses import StreamingResponse
from sqlalchemy.ext.asyncio import AsyncSession
from starlette.types import Receive, Scope, Send

from app.content.author_data import service
from app.content.author_data.schemas import LeaveInput, MyData
from app.core.admin import AuthorRoute, current_writer, require_author
from app.core.db.session import get_session
from app.core.problem import problem_responses

my_data_router = APIRouter(
    prefix="/admin/my-data",
    route_class=AuthorRoute,
    dependencies=[Depends(require_author)],
    responses=problem_responses(400, 401, 403, 413, 429, 503),
)


class _Download(StreamingResponse):
    """Closes what it streams however the sending ends, so that a lost connection gives the
    image's bytes back at once."""

    def __init__(self, content: AsyncGenerator[bytes]) -> None:
        super().__init__(
            content,
            media_type="application/zip",
            headers={
                "Content-Disposition": 'attachment; filename="my-blog-content.zip"',
                "X-Content-Type-Options": "nosniff",
            },
        )
        self._content = content

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        try:
            await super().__call__(scope, receive, send)
        finally:
            await self._content.aclose()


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
    )


# a GET without an origin check, so that the browser can open it (design D15)
@my_data_router.get(
    "/export",
    response_class=Response,
    responses={
        200: {"content": {"application/zip": {"schema": {"type": "string", "format": "binary"}}}},
        **problem_responses(429),
    },
)
async def export_my_content(
    request: Request, session: Annotated[AsyncSession, Depends(get_session)]
) -> Response:
    state = request.app.state
    return _Download(
        await service.export_content(
            session,
            state.storage,
            state.reader_memory,
            state.export_counts,
            state.clock(),
            current_writer(request).owner_id,
        )
    )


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
    # committed: the process keeps no count under the account id (the owner cannot get here)
    # only the export count: the reader's limits belong to the account, which is still there
    if owner_id is not None:
        state.export_counts.drop(owner_id)
    if state.storage.configured:
        # committed by now; after the answer, as many images take longer than a request may
        background.add_task(service.sweep_once, state.session_factory, state.storage, state.clock)

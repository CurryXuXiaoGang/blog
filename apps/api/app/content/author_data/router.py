"""A writer's own data. Every route here is an author's only (app.core.admin)."""

from __future__ import annotations

from typing import Annotated

from fastapi import APIRouter, BackgroundTasks, Depends, Request, Response
from sqlalchemy.ext.asyncio import AsyncSession

from app.content.author_data import service
from app.content.author_data.schemas import LeaveInput
from app.core.admin import AuthorRoute, current_writer, require_author
from app.core.db.session import get_session
from app.core.problem import problem_responses

my_data_router = APIRouter(
    prefix="/admin/my-data",
    route_class=AuthorRoute,
    dependencies=[Depends(require_author)],
    responses=problem_responses(400, 401, 403, 413, 503),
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
    await service.leave(
        session, current_writer(request).owner_id, keep_published=data.keep_published
    )
    state = request.app.state
    if state.storage.configured:
        # committed by now; after the answer, as many images take longer than a request may
        background.add_task(service.sweep_once, state.session_factory, state.storage, state.clock)

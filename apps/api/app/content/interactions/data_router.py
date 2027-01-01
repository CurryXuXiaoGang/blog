"""A reader's own data: taking it along and erasing it. A right, so no switch turns it off (D31)."""

from __future__ import annotations

from typing import Annotated

from fastapi import APIRouter, Depends, Request, Response
from sqlalchemy.ext.asyncio import AsyncSession

from app.content.interactions import data_service
from app.content.interactions.schemas import ReaderExport
from app.core.auth import Identity
from app.core.db.session import get_session
from app.core.problem import problem_responses
from app.core.readers import ReaderRoute, require_reader

_Reader = Annotated[Identity, Depends(require_reader)]
_Session = Annotated[AsyncSession, Depends(get_session)]

data_router = APIRouter(
    prefix="/me", route_class=ReaderRoute, dependencies=[Depends(require_reader)]
)


@data_router.get("/export", responses=problem_responses(401, 429, 503))
async def export_my_data(
    request: Request, response: Response, session: _Session, identity: _Reader
) -> ReaderExport:
    state = request.app.state
    data_service.check_rate(identity.sub, state.clock(), state.export_rate)
    response.headers["Content-Disposition"] = 'attachment; filename="blog-data.json"'
    return await data_service.export_reader(session, identity.sub)


@data_router.delete("/data", status_code=204, responses=problem_responses(401, 403, 429, 503))
async def erase_my_data(session: _Session, identity: _Reader) -> None:
    await data_service.erase_own_data(session, identity.sub)

"""The endpoints of the site owner's console. Every route here is behind app.core.owner."""

from __future__ import annotations

from typing import Annotated

from fastapi import APIRouter, Depends, Request
from sqlalchemy.ext.asyncio import AsyncSession
from starlette.exceptions import HTTPException

from app.content.owner_stats import service
from app.content.owner_stats.schemas import (
    AccountDetail,
    AccountQuery,
    Accounts,
    AccountsQuery,
    Days,
    Overview,
    OwnerTodo,
)
from app.core.db.session import get_session
from app.core.owner import OwnerRoute
from app.core.problem import problem_responses

router = APIRouter(
    prefix="/internal/owner",
    route_class=OwnerRoute,
    responses=problem_responses(400, 401, 403, 413, 503),
)
_Session = Annotated[AsyncSession, Depends(get_session)]


def _require_view_counts(request: Request) -> None:
    if not request.app.state.settings.view_count_enabled:
        raise HTTPException(404)


@router.get(
    "/overview",
    dependencies=[Depends(_require_view_counts)],
    responses=problem_responses(404),
)
async def read_owner_overview(
    request: Request, session: _Session, days: Days = Days.MONTH
) -> Overview:
    return await service.overview(session, days, request.app.state.clock())


# POST, so that no account id is part of an address, which gets logged
@router.post("/users")
async def read_owner_accounts(
    query: AccountsQuery, request: Request, session: _Session
) -> Accounts:
    return await service.accounts(session, query.ids, request.state.owner_id)


@router.post("/user")
async def read_owner_account(
    query: AccountQuery, request: Request, session: _Session
) -> AccountDetail:
    return await service.account(session, query.id, request.state.owner_id)


@router.get("/todo")
async def read_owner_todo() -> OwnerTodo:
    return OwnerTodo(posts=[], posts_total=0, profiles=[], profiles_total=0)

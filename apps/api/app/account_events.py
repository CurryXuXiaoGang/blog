"""Where the login service, server to server, says that an account was deleted."""

from __future__ import annotations

from typing import Annotated

from fastapi import APIRouter, Depends, Request
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.account_events import run_account_cleanups
from app.core.db.session import get_session
from app.core.problem import problem_responses

router = APIRouter(prefix="/internal")


@router.post("/account-events", status_code=204, responses=problem_responses(401, 503))
async def receive_account_event(
    request: Request, session: Annotated[AsyncSession, Depends(get_session)]
) -> None:
    # the signed token is the whole notice: no cookie, no Origin and no body is read
    scheme, _, token = request.headers.get("authorization", "").partition(" ")
    account_id = await request.app.state.token_verifier.verify_event(
        token if scheme.lower() == "bearer" else None
    )
    await run_account_cleanups(session, account_id, request.app.state.account_cleanups)
    # committed: nor does the process keep a count under the id
    for counter in request.app.state.account_counters:
        counter.drop(account_id)

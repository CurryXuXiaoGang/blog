"""Starting to write: open to whoever is signed in, so not under /admin (add-open-writing D7)."""

from __future__ import annotations

from collections.abc import Callable, Coroutine
from typing import Annotated, Any

from fastapi import APIRouter, Depends, Request, Response
from fastapi.exceptions import RequestValidationError
from fastapi.routing import APIRoute
from sqlalchemy.ext.asyncio import AsyncSession
from starlette.exceptions import HTTPException
from starlette.routing import Match
from starlette.types import Scope

from app.content.authors import start_service
from app.content.authors.schemas import OpenWriting, OwnProfile, StartInput
from app.content.caching import cached_json
from app.core.admin import count_write
from app.core.auth import Identity
from app.core.db.session import get_session
from app.core.errors import ConflictError, ValidationFailed
from app.core.places import is_site_owner
from app.core.problem import invalid_fields, problem_responses, unreadable_body
from app.core.readers import ReaderRoute, require_reader
from app.core.writers import GUIDELINES_VERSION


class _SwitchedRoute(APIRoute):
    """Switched off, the address does not exist: no method matches, so the router answers as for
    any address it never had. Refusing later would leave a 405 for the other methods, and come
    after `ReaderRoute` has authenticated."""

    def matches(self, scope: Scope) -> tuple[Match, Scope]:
        if not scope["app"].state.settings.open_writing:
            return Match.NONE, {}
        return super().matches(scope)


class _StartRoute(_SwitchedRoute, ReaderRoute):
    async def guard(self, request: Request) -> None:
        """Also counts the write, before the body is judged and before any lock: whatever is
        sent, but not by the site owner, who is not limited."""
        identity = await require_reader(request)
        if not is_site_owner(request, identity.sub):
            count_write(request, identity.sub)

    def get_route_handler(self) -> Callable[[Request], Coroutine[Any, Any, Response]]:
        handler = super().get_route_handler()

        async def named(request: Request) -> Response:
            """Names the fields as the authoring API does; elsewhere under /me the answer to a
            body of the wrong shape stays as it was."""
            try:
                return await handler(request)
            except RequestValidationError as refused:
                raise ValidationFailed(invalid_fields(refused.errors())) from None
            except HTTPException as refused:
                if refused.status_code != 400:  # FastAPI's answer to a body it cannot decode
                    raise
                raise ValidationFailed(unreadable_body()) from None

        return named


_Reader = Annotated[Identity, Depends(require_reader)]


def _refuse_owner(request: Request, identity: _Reader) -> None:
    """Before the fields are judged, with or without the second factor: the owner has no form to
    fill in, and nothing of the owner is stored."""
    if is_site_owner(request, identity.sub):
        raise ConflictError("你是站长，不用填这张表", extra={"code": "owner_writes"})


open_writing_router = APIRouter(route_class=_SwitchedRoute)
start_router = APIRouter(
    prefix="/me", route_class=_StartRoute, dependencies=[Depends(require_reader)]
)


@open_writing_router.get(
    "/open-writing", response_model=OpenWriting, responses=problem_responses(404)
)
async def get_open_writing(request: Request) -> Response:
    return cached_json(request, OpenWriting(guidelines_version=GUIDELINES_VERSION), {})


@start_router.post(
    "/writing",
    status_code=201,
    dependencies=[Depends(_refuse_owner)],
    responses={
        200: {"model": OwnProfile, "description": "Started before; the profile there is"},
        **problem_responses(400, 401, 403, 404, 408, 409, 413, 429, 503),
    },
)
async def start_writing(
    data: StartInput,
    request: Request,
    response: Response,
    identity: _Reader,
    session: Annotated[AsyncSession, Depends(get_session)],
) -> OwnProfile:
    state = request.app.state
    profile, created = await start_service.start_writing(
        session, identity.sub, data, rate=state.start_rate, now=state.clock()
    )
    if not created:
        response.status_code = 200
    return profile

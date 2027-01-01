"""Guard of what the site owner's console asks: the query token of the login service and nothing
else, so no cookie and no Origin."""

from __future__ import annotations

import hmac
from collections.abc import Callable, Coroutine
from typing import Any

from fastapi import Request, Response
from fastapi.routing import APIRoute

from app.core.errors import ForbiddenError


async def _require_owner(request: Request) -> None:
    scheme, _, token = request.headers.get("authorization", "").partition(" ")
    sub = await request.app.state.token_verifier.verify_owner_query(
        token if scheme.lower() == "bearer" else None
    )
    owner = request.app.state.settings.author_account_id
    # bytes, as in app.core.admin: a claim can hold anything
    if owner is None or not hmac.compare_digest(
        sub.encode(errors="surrogatepass"), owner.get_secret_value().encode()
    ):
        raise ForbiddenError("Not the site owner", extra={"code": "not_owner"})
    request.state.owner_id = sub


class OwnerRoute(APIRoute):
    """Runs the guard before the body is read, as app.core.admin.AuthorRoute does."""

    def get_route_handler(self) -> Callable[[Request], Coroutine[Any, Any, Response]]:
        handler = super().get_route_handler()

        async def guarded(request: Request) -> Response:
            await _require_owner(request)
            return await handler(request)

        return guarded

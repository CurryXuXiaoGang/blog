"""The authoring API. Every route here is the author's only (app.core.admin)."""

from __future__ import annotations

from typing import Annotated

from fastapi import APIRouter, Depends, Query

from app.core.admin import AuthorRoute, require_author
from app.core.errors import NotFoundError
from app.core.problem import problem_responses

admin_router = APIRouter(
    prefix="/admin",
    route_class=AuthorRoute,
    dependencies=[Depends(require_author)],
    responses=problem_responses(400, 401, 403, 413, 503),
)


# the three routes below stand in until the authoring operations replace them
@admin_router.get("/posts")
async def list_admin_posts(
    page: Annotated[int, Query(ge=1)] = 1,
    page_size: Annotated[int, Query(ge=1, le=50)] = 10,
) -> dict[str, object]:
    return {"items": [], "page": page, "pageSize": page_size, "total": 0}


@admin_router.post("/posts", status_code=201)
async def create_admin_post() -> None:
    return None


@admin_router.get("/posts/{post_id}", responses=problem_responses(404))
async def get_admin_post(post_id: str) -> None:
    raise NotFoundError("文章不存在", extra={"code": "not_found"})

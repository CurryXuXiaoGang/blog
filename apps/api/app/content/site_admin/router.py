"""The site owner's admin pages. Every route here is the owner's only, and to anyone else there
is no such address (app.core.admin)."""

from __future__ import annotations

import uuid
from typing import Annotated

from fastapi import APIRouter, Depends, Query

from app.content.site_admin.schemas import SiteOverview, SitePostPage, TakeDownInput
from app.core.admin import OwnerRoute, require_owner
from app.core.errors import NotFoundError
from app.core.problem import problem_responses

site_admin_router = APIRouter(
    prefix="/admin/site",
    route_class=OwnerRoute,
    dependencies=[Depends(require_owner)],
    responses=problem_responses(400, 401, 403, 404, 413, 503),
)


@site_admin_router.get("")
async def read_site_overview() -> SiteOverview:
    return SiteOverview(pending_posts=0)


@site_admin_router.get("/posts")
async def list_site_posts(
    page: Annotated[int, Query(ge=1)] = 1,
    page_size: Annotated[int, Query(ge=1, le=50)] = 10,
) -> SitePostPage:
    return SitePostPage(items=[], page=page, page_size=page_size, total=0)


@site_admin_router.post(
    "/posts/{post_id}/unpublish", status_code=204, responses=problem_responses(409, 429)
)
async def take_down_site_post(post_id: uuid.UUID, data: TakeDownInput) -> None:
    raise NotFoundError("文章不存在", extra={"code": "not_found"})


@site_admin_router.post(
    "/posts/{post_id}/restore", status_code=204, responses=problem_responses(409, 429)
)
async def restore_site_post(post_id: uuid.UUID) -> None:
    raise NotFoundError("文章不存在", extra={"code": "not_found"})

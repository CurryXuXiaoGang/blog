"""The site owner's admin pages. Every route here is the owner's only, and to anyone else there
is no such address (app.core.admin)."""

from __future__ import annotations

import uuid
from typing import Annotated

from fastapi import APIRouter, Depends, Query, Request
from sqlalchemy.ext.asyncio import AsyncSession

from app.content.site_admin.schemas import (
    ResumeWriterInput,
    SiteOverview,
    SitePostPage,
    SiteWriterPage,
    Stopped,
    StopWriterInput,
    TakeDownInput,
)
from app.content.site_admin.service import SiteAdminService
from app.core.admin import OwnerRoute, require_owner
from app.core.db.session import get_session
from app.core.problem import problem_responses

site_admin_router = APIRouter(
    prefix="/admin/site",
    route_class=OwnerRoute,
    dependencies=[Depends(require_owner)],
    responses=problem_responses(400, 401, 403, 404, 413, 503),
)


def _service(
    request: Request, session: Annotated[AsyncSession, Depends(get_session)]
) -> SiteAdminService:
    return SiteAdminService(
        session,
        public_site_url=request.app.state.settings.public_site_url,
        clock=request.app.state.clock,
    )


Service = Annotated[SiteAdminService, Depends(_service)]


@site_admin_router.get("")
async def read_site_overview(service: Service) -> SiteOverview:
    return await service.overview()


@site_admin_router.get("/posts")
async def list_site_posts(
    service: Service,
    page: Annotated[int, Query(ge=1)] = 1,
    page_size: Annotated[int, Query(ge=1, le=50)] = 10,
) -> SitePostPage:
    return await service.list_posts(page, page_size)


@site_admin_router.post(
    "/posts/{post_id}/unpublish", status_code=204, responses=problem_responses(409, 429)
)
async def take_down_site_post(post_id: uuid.UUID, data: TakeDownInput, service: Service) -> None:
    await service.take_down(post_id, data.reason)


@site_admin_router.post(
    "/posts/{post_id}/restore", status_code=204, responses=problem_responses(409, 429)
)
async def restore_site_post(post_id: uuid.UUID, service: Service) -> None:
    await service.restore(post_id)


@site_admin_router.get("/writers")
async def list_site_writers(
    service: Service,
    page: Annotated[int, Query(ge=1)] = 1,
    page_size: Annotated[int, Query(ge=1, le=50)] = 10,
) -> SiteWriterPage:
    return await service.list_writers(page, page_size)


# whom they act on is in the body: an address would put it into the access logs (D1)
@site_admin_router.post("/writers/stop", responses=problem_responses(429))
async def stop_site_writer(data: StopWriterInput, service: Service) -> Stopped:
    return await service.stop(data.profile_id)


@site_admin_router.post("/writers/resume", status_code=204, responses=problem_responses(429))
async def resume_site_writer(data: ResumeWriterInput, service: Service) -> None:
    await service.resume(data.stopped_at)

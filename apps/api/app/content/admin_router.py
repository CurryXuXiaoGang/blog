"""The authoring API. Every route here is the author's only (app.core.admin)."""

from __future__ import annotations

import hashlib
import uuid
from typing import Annotated

from fastapi import APIRouter, Depends, Query, Request, Response
from sqlalchemy.ext.asyncio import AsyncSession

from app.content.admin_schemas import (
    AdminMe,
    AdminPost,
    AdminPostPage,
    AdminQuota,
    AdminTags,
    CreateInput,
    SaveInput,
    VersionInput,
)
from app.content.admin_service import AdminService
from app.core.admin import AuthorRoute, current_writer, require_author
from app.core.db.session import get_session
from app.core.problem import problem_responses

admin_router = APIRouter(
    prefix="/admin",
    route_class=AuthorRoute,
    dependencies=[Depends(require_author)],
    responses=problem_responses(400, 401, 403, 413, 503),
)


def _service(
    request: Request, session: Annotated[AsyncSession, Depends(get_session)]
) -> AdminService:
    return AdminService(
        session,
        public_site_url=request.app.state.settings.public_site_url,
        owner_id=current_writer(request).owner_id,
        clock=request.app.state.clock,
    )


Service = Annotated[AdminService, Depends(_service)]


@admin_router.get("/me")
async def get_admin_me(request: Request) -> AdminMe:
    owner_id = current_writer(request).owner_id
    scope = None if owner_id is None else hashlib.sha256(owner_id.encode()).hexdigest()[:16]
    return AdminMe(is_owner=owner_id is None, backup_scope=scope)


@admin_router.get("/quota")
async def get_admin_quota(service: Service) -> AdminQuota:
    return await service.quota()


@admin_router.get("/posts")
async def list_admin_posts(
    service: Service,
    page: Annotated[int, Query(ge=1)] = 1,
    page_size: Annotated[int, Query(ge=1, le=50)] = 10,
) -> AdminPostPage:
    return await service.list_posts(page=page, page_size=page_size)


@admin_router.get("/tags")
async def list_admin_tags(service: Service) -> AdminTags:
    return await service.used_tags()


@admin_router.post(
    "/posts",
    status_code=201,
    responses={200: {"model": AdminPost}, **problem_responses(409, 410)},
)
async def create_admin_post(data: CreateInput, service: Service, response: Response) -> AdminPost:
    post, created = await service.create(data)
    if not created:
        response.status_code = 200
    return post


@admin_router.get("/posts/{post_id}", responses=problem_responses(404))
async def get_admin_post(post_id: uuid.UUID, service: Service) -> AdminPost:
    return await service.get(post_id)


@admin_router.put("/posts/{post_id}", responses=problem_responses(404, 409))
async def save_admin_post(post_id: uuid.UUID, data: SaveInput, service: Service) -> AdminPost:
    return await service.save(post_id, data)


@admin_router.post("/posts/{post_id}/publish", responses=problem_responses(404, 409, 429))
async def publish_admin_post(post_id: uuid.UUID, data: VersionInput, service: Service) -> AdminPost:
    return await service.publish(post_id, data.version)


@admin_router.post("/posts/{post_id}/unpublish", responses=problem_responses(404, 409))
async def unpublish_admin_post(
    post_id: uuid.UUID, data: VersionInput, service: Service
) -> AdminPost:
    return await service.unpublish(post_id, data.version)


@admin_router.post("/posts/{post_id}/discard", responses=problem_responses(404, 409))
async def discard_admin_post(post_id: uuid.UUID, data: VersionInput, service: Service) -> AdminPost:
    return await service.discard(post_id, data.version)


@admin_router.post(
    "/posts/{post_id}/delete", status_code=204, responses=problem_responses(404, 409)
)
async def delete_admin_post(post_id: uuid.UUID, data: VersionInput, service: Service) -> None:
    await service.delete_draft(post_id, data.version)

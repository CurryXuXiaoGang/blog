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
from app.content.authors import service as author_service
from app.content.authors.schemas import OwnProfile, ProfileInput
from app.core.admin import AuthorRoute, current_writer, require_author
from app.core.db.session import get_session
from app.core.errors import NotFoundError
from app.core.problem import problem_responses

admin_router = APIRouter(
    prefix="/admin",
    route_class=AuthorRoute,
    dependencies=[Depends(require_author)],
    responses=problem_responses(400, 401, 403, 408, 413, 429, 503),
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


def _require_profiles(request: Request) -> None:
    """A dependency, so that the guard has refused strangers before the switch says anything."""
    if not request.app.state.settings.author_profiles_enabled:
        raise NotFoundError("作者资料功能没有开启", extra={"code": "profiles_off"})


@admin_router.get(
    "/profile", dependencies=[Depends(_require_profiles)], responses=problem_responses(404)
)
async def get_admin_profile(
    request: Request, session: Annotated[AsyncSession, Depends(get_session)]
) -> OwnProfile:
    return await author_service.get_own_profile(session, current_writer(request).owner_id)


@admin_router.put(
    "/profile",
    dependencies=[Depends(_require_profiles)],
    responses=problem_responses(404, 429),
)
async def save_admin_profile(
    data: ProfileInput, request: Request, session: Annotated[AsyncSession, Depends(get_session)]
) -> OwnProfile:
    state = request.app.state
    return await author_service.update_own_profile(
        session,
        current_writer(request).owner_id,
        data,
        rate=state.profile_rate,
        clock=state.clock,
    )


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


@admin_router.post("/posts/{post_id}/publish", responses=problem_responses(404, 409))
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


@admin_router.post("/posts/{post_id}/submit", responses=problem_responses(404, 409, 429))
async def submit_admin_post(
    post_id: uuid.UUID, data: VersionInput, service: Service, request: Request
) -> AdminPost:
    return await service.submit(post_id, data.version, rate=request.app.state.submit_rate)


@admin_router.post("/posts/{post_id}/withdraw", responses=problem_responses(404, 409))
async def withdraw_admin_post(
    post_id: uuid.UUID, data: VersionInput, service: Service
) -> AdminPost:
    return await service.withdraw(post_id, data.version)


@admin_router.post(
    "/posts/{post_id}/delete", status_code=204, responses=problem_responses(404, 409)
)
async def delete_admin_post(post_id: uuid.UUID, data: VersionInput, service: Service) -> None:
    await service.delete_draft(post_id, data.version)

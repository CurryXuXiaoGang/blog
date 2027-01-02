"""The review of pen names and bios. Every route here is the site owner's only, and to anyone
else there is no such address (app.core.admin)."""

from __future__ import annotations

from typing import Annotated

from fastapi import APIRouter, Depends, Query
from sqlalchemy.ext.asyncio import AsyncSession

from app.content.review.profiles_service import ProfileReviewService
from app.content.review.schemas import (
    PendingProfilePage,
    ProfileApproveInput,
    ProfileReturnInput,
)
from app.core.admin import OwnerRoute, require_owner
from app.core.db.session import get_session
from app.core.problem import problem_responses

profile_reviews_router = APIRouter(
    prefix="/admin/profile-reviews",
    route_class=OwnerRoute,
    dependencies=[Depends(require_owner)],
    responses=problem_responses(400, 401, 403, 404, 413, 503),
)


def _service(session: Annotated[AsyncSession, Depends(get_session)]) -> ProfileReviewService:
    return ProfileReviewService(session)


Service = Annotated[ProfileReviewService, Depends(_service)]


@profile_reviews_router.get("")
async def list_profile_reviews(
    service: Service,
    page: Annotated[int, Query(ge=1)] = 1,
    page_size: Annotated[int, Query(ge=1, le=50)] = 10,
) -> PendingProfilePage:
    return await service.list(page, page_size)


@profile_reviews_router.post("/approve", status_code=204, responses=problem_responses(409, 429))
async def approve_profile_review(data: ProfileApproveInput, service: Service) -> None:
    await service.approve(data.profile_id, data.seen)


@profile_reviews_router.post("/return", status_code=204, responses=problem_responses(409, 429))
async def return_profile_review(data: ProfileReturnInput, service: Service) -> None:
    await service.give_back(data.profile_id, data.seen, data.reason)

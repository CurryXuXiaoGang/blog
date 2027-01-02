"""The review API. Every route here is the site owner's only, and to anyone else there is no such
address (app.core.admin)."""

from __future__ import annotations

import uuid
from typing import Annotated

from fastapi import APIRouter, Depends, Query, Request, Response
from sqlalchemy.ext.asyncio import AsyncSession

from app.content.media.router import IMAGE_CONTENT, media_service, private_image
from app.content.review.schemas import (
    Approved,
    ApproveInput,
    PendingReviewPage,
    ReturnInput,
    ReviewDetail,
)
from app.content.review.service import ReviewService
from app.core.admin import OwnerRoute, require_owner
from app.core.db.session import get_session
from app.core.problem import problem_responses

review_router = APIRouter(
    prefix="/admin/reviews",
    route_class=OwnerRoute,
    dependencies=[Depends(require_owner)],
    responses=problem_responses(400, 401, 403, 404, 413, 503),
)

Session = Annotated[AsyncSession, Depends(get_session)]


def _service(request: Request, session: Session) -> ReviewService:
    return ReviewService(
        session,
        public_site_url=request.app.state.settings.public_site_url,
        clock=request.app.state.clock,
    )


Service = Annotated[ReviewService, Depends(_service)]


@review_router.get("")
async def list_reviews(
    service: Service,
    page: Annotated[int, Query(ge=1)] = 1,
    page_size: Annotated[int, Query(ge=1, le=50)] = 10,
) -> PendingReviewPage:
    return await service.list_pending(page, page_size)


@review_router.get("/{submission_id}")
async def get_review(submission_id: uuid.UUID, service: Service) -> ReviewDetail:
    return await service.get(submission_id)


@review_router.get(
    "/{submission_id}/images/{media_id}",
    response_class=Response,
    responses={200: {"content": IMAGE_CONTENT}},
)
async def read_review_image(
    submission_id: uuid.UUID,
    media_id: uuid.UUID,
    service: Service,
    request: Request,
    session: Session,
) -> Response:
    writer = await service.writer_of_image(submission_id, media_id)
    return private_image(await media_service(request, session, writer).read_for_author(media_id))


@review_router.post("/{submission_id}/approve", responses=problem_responses(409, 429))
async def approve_review(
    submission_id: uuid.UUID, data: ApproveInput, service: Service
) -> Approved:
    return await service.approve(submission_id, data.profile_seen)


@review_router.post(
    "/{submission_id}/return", status_code=204, responses=problem_responses(409, 429)
)
async def return_review(submission_id: uuid.UUID, data: ReturnInput, service: Service) -> None:
    await service.give_back(submission_id, data.reason)

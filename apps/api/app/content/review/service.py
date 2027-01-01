"""What the site owner sees of the submissions that wait, whoever wrote them."""

from __future__ import annotations

import uuid
from collections.abc import Callable
from datetime import UTC, datetime
from typing import cast

from sqlalchemy import Row
from sqlalchemy.ext.asyncio import AsyncSession

from app.content import services
from app.content.admin_service import as_published
from app.content.media import repositories as media_repositories
from app.content.media.service import image_not_found, mentioned_media_ids
from app.content.models import Language, PostStatus, PostWorkingCopy
from app.content.review import repositories
from app.content.review.models import PostReview
from app.content.review.schemas import (
    PendingReview,
    PendingReviewPage,
    ReviewDetail,
    ReviewImage,
)
from app.content.tags import clean_tags
from app.core.errors import NotFoundError

_Submission = Row[PostReview, PostWorkingCopy, str | None, str | None, str | None]


def _listed(row: _Submission) -> PendingReview:
    review, copy, pen_name, status, _ = row
    return PendingReview(
        submission_id=review.submission_id,
        title=as_published(copy)["title"],
        pen_name=pen_name,
        submitted_at=review.submitted_at.astimezone(UTC),
        is_update=status is not None,
    )


class ReviewService:
    def __init__(
        self, session: AsyncSession, *, public_site_url: str, clock: Callable[[], datetime]
    ) -> None:
        self.session = session
        self.public_site_url = public_site_url
        self.clock = clock

    async def list_pending(self, page: int, page_size: int) -> PendingReviewPage:
        total = await repositories.count_submissions(self.session)
        offset = (page - 1) * page_size
        # past the end there is nothing to fetch, and a huge page would overflow the database offset
        rows = (
            await repositories.list_submissions(self.session, offset=offset, limit=page_size)
            if offset < total
            else []
        )
        return PendingReviewPage(
            items=[_listed(row) for row in rows], page=page, page_size=page_size, total=total
        )

    async def get(self, submission_id: uuid.UUID) -> ReviewDetail:
        row = await self._find(submission_id)
        _, copy, _, status, public_slug = row
        return ReviewDetail(
            **_listed(row).model_dump(),
            **{name: text for name, text in as_published(copy).items() if name != "title"},
            tags=clean_tags(copy.tags)[0],
            language=cast(Language, copy.language),  # the column's check allows nothing else
            reading_minutes=services.reading_minutes(copy.body_markdown),
            images=await self._images(submission_id, copy),
            public_url=services.public_url(self.public_site_url, public_slug)
            if status == PostStatus.PUBLISHED and public_slug
            else None,
        )

    async def author_of(self, submission_id: uuid.UUID, media_id: uuid.UUID) -> str:
        """Whose submission it is, if its text mentions the image: the only ones shown here."""
        review, copy, *_ = await self._find(submission_id)
        if media_id not in mentioned_media_ids(copy.body_markdown):
            raise image_not_found()
        return review.user_id

    async def _find(self, submission_id: uuid.UUID) -> _Submission:
        row = await repositories.find_submission(self.session, submission_id)
        if row is None:
            raise NotFoundError("这次提交已经不在等待审核", extra={"code": "review_gone"})
        return row

    async def _images(self, submission_id: uuid.UUID, copy: PostWorkingCopy) -> list[ReviewImage]:
        body = copy.body_markdown
        wanted = mentioned_media_ids(body)
        if not wanted:
            return []
        found = await media_repositories.find_in_use(self.session, wanted, owner_id=copy.user_id)
        ids = sorted(
            (media.id for media in found),
            key=lambda media_id: body.index(media_repositories.reference(media_id)),
        )
        images = f"/api/v1/admin/reviews/{submission_id}/images"
        return [ReviewImage(id=media_id, path=f"{images}/{media_id}") for media_id in ids]

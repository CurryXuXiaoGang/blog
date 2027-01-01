"""What the site owner sees of the submissions that wait, whoever wrote them, and decides."""

from __future__ import annotations

import uuid
from collections.abc import AsyncGenerator, Callable
from contextlib import AbstractAsyncContextManager, asynccontextmanager
from datetime import UTC, datetime
from typing import cast

from sqlalchemy import Row
from sqlalchemy.exc import DBAPIError
from sqlalchemy.ext.asyncio import AsyncSession

from app.content import services
from app.content.admin_service import (
    NOT_IN_A_BODY,
    REVIEW_GONE,
    AdminService,
    as_published,
    review_gone,
)
from app.content.authors import service as authors
from app.content.media import repositories as media_repositories
from app.content.media.service import image_not_found, mentioned_media_ids
from app.content.models import Language, PostStatus, PostWorkingCopy
from app.content.review import repositories
from app.content.review.models import PostReview
from app.content.review.schemas import (
    Approved,
    PendingReview,
    PendingReviewPage,
    ReviewDetail,
    ReviewImage,
)
from app.content.tags import clean_tags
from app.core.db.repositories import limit_lock_waits, waited_too_long
from app.core.errors import (
    ForbiddenError,
    NotFoundError,
    TooManyRequestsError,
    UnauthorizedError,
    ValidationFailed,
)
from app.core.schemas import FieldError
from app.core.writers import hold_membership

_Submission = Row[PostReview, PostWorkingCopy, str | None, str | None, str | None]

_LONGEST_REASON = 500
# how long the site owner waits for each lock that somebody else holds (design D22)
LOCK_SECONDS = 5.0
_RETRY_SECONDS = 5


def _try_again(message: str, code: str) -> TooManyRequestsError:
    # 429 and not 503: a limit that was set, not a fault for the alarm on 5xx to count
    return TooManyRequestsError(message, _RETRY_SECONDS, extra={"code": code})


def clean_reason(typed: str) -> str:
    """The reason as the writer will read it: lines and all, without the space around it."""
    reason = typed.strip()
    if not reason:
        error = FieldError(field="reason", code="required", message="此项必填")
    elif len(reason) > _LONGEST_REASON:
        message = f"最多 {_LONGEST_REASON} 个字符"
        error = FieldError(field="reason", code="too_long", message=message)
    elif NOT_IN_A_BODY.search(reason):
        error = FieldError(field="reason", code="invalid_format", message="含有不允许的字符")
    else:
        return reason
    raise ValidationFailed([error.model_dump()])


@asynccontextmanager
async def decided_soon(session: AsyncSession, message: str, code: str) -> AsyncGenerator[None]:
    """Waits only so long for whoever holds a lock, and then changes nothing (design D22 of
    add-post-review); `message` and `code` say what is busy."""
    await limit_lock_waits(session, LOCK_SECONDS)
    try:
        yield
    except DBAPIError as error:
        if not waited_too_long(error):
            raise
        await session.rollback()  # the connection goes back before the answer does
        raise _try_again(message, code) from None


async def hold_writer(session: AsyncSession, user_id: str) -> None:
    """Hold the list row of the writer whose work the site owner decides on, before any other
    lock; call it inside `decided_soon`."""
    try:
        await hold_membership(session, user_id)
    except ForbiddenError, UnauthorizedError:
        # the writer has left, or the account is gone: the owner is told about what waited,
        # not about an account (design D16 of add-post-review)
        raise review_gone() from None
    except DBAPIError as error:
        if not waited_too_long(error):
            raise
        # writes share this lock, so only leaving or a deletion notice is waited for
        await session.rollback()
        raise _try_again("这位作者正在退出或注销，请稍后再试", "writer_leaving") from None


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
        review, copy, _, status, public_slug = row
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
            profile=await authors.profile_to_publish(self.session, review.user_id),
        )

    async def writer_of_image(self, submission_id: uuid.UUID, media_id: uuid.UUID) -> str:
        """Whose submission it is, if its text mentions the image: the only ones shown here."""
        review, copy, *_ = await self._find(submission_id)
        if media_id not in mentioned_media_ids(copy.body_markdown):
            raise image_not_found()
        return review.user_id

    async def approve(self, submission_id: uuid.UUID, profile_seen: str) -> Approved:
        """Make the submission public, still as its writer's post, with the profile read."""
        async with self._decided_soon():
            review, writer = await self._to_decide(submission_id)
            post = await writer.publish_reviewed(
                review.post_id,
                submission_id=submission_id,
                version=review.version,
                profile_seen=profile_seen,
            )
        assert post.public_url  # just published
        return Approved(public_url=post.public_url)

    async def give_back(self, submission_id: uuid.UUID, reason: str) -> None:
        """Let the writer go on with the post, and tell them why; readers see no change."""
        reason = clean_reason(reason)
        async with self._decided_soon():
            review, writer = await self._to_decide(submission_id)
            post_id, version = review.post_id, review.version
            await writer.lock_submission(post_id, submission_id=submission_id, version=version)
            # a second safeguard, should something ever delete a review without the locks (D16)
            if not await repositories.mark_returned(self.session, post_id, reason):
                raise review_gone()
            await self.session.commit()

    def _decided_soon(self) -> AbstractAsyncContextManager[None]:
        return decided_soon(self.session, "有别的操作正在处理这篇文章，请稍后再试", "review_busy")

    async def _to_decide(self, submission_id: uuid.UUID) -> tuple[PostReview, AdminService]:
        """The submission as it is before any lock but the writer's, which is held from here on,
        and the service that acts for its writer."""
        row = await repositories.find_submission(self.session, submission_id)
        if row is None:
            raise review_gone()
        review = row[0]
        writer = AdminService(
            self.session,
            public_site_url=self.public_site_url,
            owner_id=review.user_id,
            clock=self.clock,
        )
        await hold_writer(self.session, review.user_id)
        return review, writer

    async def _find(self, submission_id: uuid.UUID) -> _Submission:
        row = await repositories.find_submission(self.session, submission_id)
        if row is None:
            raise NotFoundError(REVIEW_GONE, extra={"code": "review_gone"})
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

"""What the site owner sees of the submissions that wait, whoever wrote them, and decides."""

from __future__ import annotations

import uuid
from collections.abc import AsyncGenerator, Callable
from contextlib import asynccontextmanager
from datetime import UTC, datetime
from typing import cast

from sqlalchemy import Row
from sqlalchemy.exc import DBAPIError
from sqlalchemy.ext.asyncio import AsyncSession

from app.content import services
from app.content.admin_service import (
    REVIEW_GONE,
    AdminService,
    as_published,
    clean_reason,
    review_gone,
    try_again,
    unless_writer_leaving,
)
from app.content.authors import service as authors
from app.content.media import repositories as media_repositories
from app.content.media.service import image_not_found, mentioned_media_ids
from app.content.models import Language, Post, PostStatus, PostWorkingCopy
from app.content.review import repositories
from app.content.review.models import PostReview
from app.content.review.schemas import (
    Approved,
    ChangedField,
    PendingReview,
    PendingReviewPage,
    ReviewDetail,
    ReviewImage,
)
from app.content.tags import clean_tags
from app.core.db.repositories import limit_lock_waits, waited_too_long
from app.core.errors import ForbiddenError, NotFoundError, UnauthorizedError
from app.core.writers import hold_membership, lock_stops

_Submission = Row[PostReview, PostWorkingCopy, str | None, str | None, str | None]

# how long the site owner waits for each lock that somebody else holds (design D22)
LOCK_SECONDS = 5.0


@asynccontextmanager
async def decided_soon(
    session: AsyncSession,
    message: str = "有别的操作正在处理这篇文章，请稍后再试",
    code: str = "review_busy",
) -> AsyncGenerator[None]:
    """What the site owner decides: it waits only so long for whoever holds a lock, and then
    changes nothing (design D22); `message` and `code` say what is busy."""
    await limit_lock_waits(session, LOCK_SECONDS)
    try:
        yield
    except DBAPIError as error:
        if not waited_too_long(error):
            raise
        await session.rollback()  # the connection goes back before the answer does
        raise try_again(message, code) from None


async def hold_writer(session: AsyncSession, user_id: str) -> None:
    """Hold the list row of the writer whose work the site owner decides on, and queue behind a
    stop of them, before any other lock; call it inside `decided_soon`. A stop does not keep what
    the writer handed in before it from being decided (add-open-writing D13)."""
    try:
        async with unless_writer_leaving(session):
            await hold_membership(session, user_id, by_owner=True)
    except ForbiddenError, UnauthorizedError:
        # the writer has left, or the account is gone: the owner is told about what waited,
        # not about an account (design D16 of add-post-review)
        raise review_gone() from None
    # a stop changes nothing of what is decided, but is waited for as any other work on the writer:
    # the busy answer of `decided_soon`, should that take too long (add-writer-controls D10)
    await lock_stops(session, user_id)


def listed(row: _Submission) -> PendingReview:
    review, copy, pen_name, status, _ = row
    return PendingReview(
        submission_id=review.submission_id,
        title=as_published(copy)["title"],
        pen_name=pen_name,
        submitted_at=review.submitted_at.astimezone(UTC),
        is_update=status is not None,
    )


def _changed(copy: PostWorkingCopy, post: Post, public_slug: str | None) -> list[ChangedField]:
    """What publishing the submission would show differently."""
    submitted = as_published(copy)
    compared: list[tuple[ChangedField, object, object]] = [
        ("title", submitted["title"], post.title),
        ("summary", submitted["summary"], post.summary),
        ("slug", submitted["slug"], public_slug),
        ("tags", clean_tags(copy.tags)[0], post.tags),
        ("language", copy.language, post.language),
        ("bodyMarkdown", submitted["body_markdown"], post.body_markdown),
    ]
    return [name for name, new, old in compared if new != old]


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
            items=[listed(row) for row in rows], page=page, page_size=page_size, total=total
        )

    async def get(self, submission_id: uuid.UUID) -> ReviewDetail:
        row = await self._find(submission_id)
        review, copy, _, status, public_slug = row
        public = await repositories.find_public(self.session, review.post_id)
        return ReviewDetail(
            **listed(row).model_dump(),
            **{name: text for name, text in as_published(copy).items() if name != "title"},
            tags=clean_tags(copy.tags)[0],
            language=cast(Language, copy.language),  # the column's check allows nothing else
            reading_minutes=services.reading_minutes(copy.body_markdown),
            changed=_changed(copy, public, public_slug) if public else [],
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
        async with decided_soon(self.session):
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
        async with decided_soon(self.session):
            review, writer = await self._to_decide(submission_id)
            post_id, version = review.post_id, review.version
            await writer.lock_submission(post_id, submission_id=submission_id, version=version)
            # a second safeguard, should something ever delete a review without the locks (D16)
            if not await repositories.mark_returned(self.session, post_id, reason):
                raise review_gone()
            await self.session.commit()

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

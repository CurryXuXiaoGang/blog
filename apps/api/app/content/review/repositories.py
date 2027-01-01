from __future__ import annotations

import uuid
from collections.abc import Sequence
from datetime import datetime

from sqlalchemy import ColumnElement, Row, Select, and_, delete, func, select, update
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.content.authors.models import AuthorProfile
from app.content.models import Post, PostSlug, PostWorkingCopy
from app.content.review.models import PostReview
from app.core.db.ownership import owned_by
from app.core.writers import AuthorAccount


async def lock_state(session: AsyncSession, post_id: uuid.UUID) -> PostReview | None:
    """The post's review as it now is. The caller already holds the lock of its working copy,
    which is what makes everyone who changes a review take turns (design D3); only the writer's
    leaving goes without it, and waits for the caller at the writer's list row (design D16)."""
    statement = select(PostReview).where(PostReview.post_id == post_id).with_for_update()
    # not what this session read before it had the lock
    statement = statement.execution_options(populate_existing=True)
    return (await session.execute(statement)).scalar_one_or_none()


async def count_pending(session: AsyncSession, *, owner_id: str | None) -> int:
    """The writer's posts that wait for the site owner; returned ones do not."""
    statement = (
        select(func.count())
        .select_from(PostReview)
        .where(owned_by(PostReview.user_id, owner_id), PostReview.state == "pending")
    )
    return (await session.execute(statement)).scalar_one()


async def put_pending(
    session: AsyncSession,
    post_id: uuid.UUID,
    *,
    user_id: str,
    submission_id: uuid.UUID,
    version: int,
    submitted_at: datetime,
) -> PostReview:
    """Make the post wait for review, in place of a review that was returned."""
    submission = {
        "submission_id": submission_id,
        "state": "pending",
        "version": version,
        "submitted_at": submitted_at,
        "reason": None,
    }
    statement = (
        insert(PostReview)
        .values(post_id=post_id, user_id=user_id, **submission)
        .on_conflict_do_update(index_elements=[PostReview.post_id], set_=submission)
        .returning(PostReview)
        .execution_options(populate_existing=True)
    )
    return (await session.execute(statement)).scalar_one()


async def mark_returned(session: AsyncSession, post_id: uuid.UUID, reason: str) -> bool:
    """Give the review that waits back to its writer; whether there still was one."""
    statement = (
        update(PostReview)
        .where(PostReview.post_id == post_id, PostReview.state == "pending")
        .values(state="returned", reason=reason)
        .returning(PostReview.post_id)
    )
    return (await session.execute(statement)).first() is not None


async def put_returned(
    session: AsyncSession,
    post_id: uuid.UUID,
    *,
    user_id: str,
    reason: str,
    version: int,
    now: datetime,
) -> None:
    """Give the writer a post the site owner took offline, in place of any review it had. That
    review's time of submission stays, and its submission can no longer be decided on."""
    returned = {
        "submission_id": uuid.uuid4(),
        "state": "returned",
        "version": version,
        "reason": reason,
    }
    statement = (
        insert(PostReview)
        .values(post_id=post_id, user_id=user_id, submitted_at=now, **returned)
        .on_conflict_do_update(index_elements=[PostReview.post_id], set_=returned)
    )
    await session.execute(statement)


async def delete_review(session: AsyncSession, post_id: uuid.UUID) -> bool:
    """Whether there still was one to delete."""
    statement = (
        delete(PostReview).where(PostReview.post_id == post_id).returning(PostReview.post_id)
    )
    return (await session.execute(statement)).first() is not None


async def delete_reviews_of(session: AsyncSession, user_id: str) -> None:
    """Waiting or returned. The caller holds the writer's list row alone, which keeps a new review
    from being added meanwhile (design D15)."""
    await session.execute(delete(PostReview).where(PostReview.user_id == user_id))


# The site owner's side. These see every writer's submissions: that is what reviewing is.


def _waits_as_submitted() -> ColumnElement[bool]:
    """Joins a review to its working copy only while it waits and the copy is what was handed in:
    the same writer's, not deleted, not written to since.

    The writer must also still be listed: taking somebody off the list by hand leaves their reviews
    behind, and nobody could decide on them. Only the row counts, not whether they may write now
    (design D20)."""
    return and_(
        PostReview.state == "pending",
        PostWorkingCopy.id == PostReview.post_id,
        PostWorkingCopy.user_id == PostReview.user_id,
        PostWorkingCopy.version == PostReview.version,
        PostWorkingCopy.deleted_at.is_(None),
        PostReview.user_id.in_(select(AuthorAccount.user_id)),
    )


def _submissions() -> Select[PostReview, PostWorkingCopy, str | None, str | None, str | None]:
    """Each with the writer's name, and the status and current slug of the post once it has been
    public."""
    return (
        select(PostReview, PostWorkingCopy, AuthorProfile.name, Post.status, PostSlug.slug)
        .select_from(PostReview)
        .join(PostWorkingCopy, _waits_as_submitted())
        .outerjoin(AuthorProfile, AuthorProfile.user_id == PostReview.user_id)
        .outerjoin(Post, Post.id == PostReview.post_id)
        .outerjoin(PostSlug, (PostSlug.post_id == PostReview.post_id) & PostSlug.is_current)
    )


async def count_submissions(session: AsyncSession) -> int:
    statement = (
        select(func.count()).select_from(PostReview).join(PostWorkingCopy, _waits_as_submitted())
    )
    return (await session.execute(statement)).scalar_one()


async def submission_times(session: AsyncSession, user_id: str) -> Sequence[datetime]:
    """When one writer handed in what the site owner's list shows of theirs, newest first."""
    statement = (
        select(PostReview.submitted_at)
        .join(PostWorkingCopy, _waits_as_submitted())
        .where(PostReview.user_id == user_id)
        .order_by(PostReview.submitted_at.desc())
    )
    return (await session.scalars(statement)).all()


async def list_submissions(
    session: AsyncSession, *, offset: int, limit: int
) -> Sequence[Row[PostReview, PostWorkingCopy, str | None, str | None, str | None]]:
    """First handed in first."""
    statement = (
        _submissions()
        .order_by(PostReview.submitted_at, PostReview.submission_id)
        .offset(offset)
        .limit(limit)
    )
    return (await session.execute(statement)).all()


async def find_public(session: AsyncSession, post_id: uuid.UUID) -> Post | None:
    """What readers see, or saw before a takedown, of a submission's post."""
    statement = select(Post).where(Post.id == post_id, Post.published_at.is_not(None))
    return (await session.execute(statement)).scalar_one_or_none()


async def find_submission(
    session: AsyncSession, submission_id: uuid.UUID
) -> Row[PostReview, PostWorkingCopy, str | None, str | None, str | None] | None:
    statement = _submissions().where(PostReview.submission_id == submission_id)
    return (await session.execute(statement)).one_or_none()

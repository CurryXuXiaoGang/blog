"""The statements of an author's leaving and export.

Every ownership condition of leaving goes through `_written_by`; export only reads, and is the one
place where NULL, the site owner, may be matched.
"""

from __future__ import annotations

import uuid
from collections.abc import Sequence
from datetime import datetime
from typing import Any

from sqlalchemy import ColumnElement, SQLColumnExpression, delete, func, select, update
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.content.author_data.models import RetiredHandle
from app.content.authors.models import AuthorProfile
from app.content.interactions.models import PostViewCount
from app.content.media.models import Media
from app.content.media.repositories import reference
from app.content.models import Post, PostSlug, PostStatus, PostWorkingCopy
from app.content.review.models import PostReview
from app.core.db.ownership import owned_by
from app.core.writers import KEPT_OWNER, REMOVED_OWNER, AuthorAccount, WritingStop

# Every UPDATE below names updated_at, which keeps onupdate from refreshing it: the time of leaving
# on these rows would link them to the account's other traces. What stays public keeps its own
# value; what does not keeps only the day of it, as a time from just before leaving links them too.

# what a removed publication shows: neither column may be empty
_REMOVED_TEXT = "已删除"


def _day_of(column: ColumnElement[Any] | SQLColumnExpression[Any]) -> ColumnElement[datetime]:
    """A time to the day only, as the marker of a deleted account has the exact one of leaving.
    The day is the author's (Asia/Shanghai)."""
    return func.date_trunc("day", column, "Asia/Shanghai")


def _written_by(
    column: SQLColumnExpression[str] | SQLColumnExpression[str | None], user_id: str
) -> ColumnElement[bool]:
    """Plain equality with an account id or a marker, never `owned_by`: NULL is the site owner,
    whose rows nothing here may match."""
    return column == user_id


async def keep_published(session: AsyncSession, user_id: str) -> None:
    """Pass the published posts, and the images they refer to, to the anonymous marker; what
    stays under the account id is then removed like everything else."""
    published = (_written_by(Post.user_id, user_id), Post.status == PostStatus.PUBLISHED)
    # an edit not yet published goes: the working copy becomes what readers see
    await session.execute(
        update(PostWorkingCopy)
        .where(
            _written_by(PostWorkingCopy.user_id, user_id),
            *published,
            PostWorkingCopy.id == Post.id,
            PostSlug.post_id == Post.id,
            PostSlug.is_current,
        )
        .values(
            slug=PostSlug.slug,
            title=Post.title,
            summary=Post.summary,
            body_markdown=Post.body_markdown,
            tags=Post.tags,
            language=Post.language,
            user_id=KEPT_OWNER,
            # readers never saw these
            created_at=_day_of(PostWorkingCopy.created_at),
            updated_at=_day_of(PostWorkingCopy.updated_at),
        )
    )
    bodies = (await session.scalars(select(Post.body_markdown).where(*published))).all()
    in_use = await session.scalars(
        select(Media.id).where(_written_by(Media.user_id, user_id), Media.deleted_at.is_(None))
    )
    # as the public image route looks for it, so that whatever readers can see now stays
    referred_to = [image for image in in_use if any(reference(image) in body for body in bodies)]
    await session.execute(
        update(Media)
        .where(_written_by(Media.user_id, user_id), Media.id.in_(referred_to))
        .values(user_id=KEPT_OWNER, updated_at=Media.updated_at)
    )
    # last: the two above find the posts by the account id
    await session.execute(
        update(Post).where(*published).values(user_id=KEPT_OWNER, updated_at=Post.updated_at)
    )


async def remove_posts(session: AsyncSession, user_id: str) -> None:
    """The rows stay, so that their addresses are never handed out again."""
    # before the owner changes: these two find the posts by the account id
    await session.execute(
        delete(PostViewCount).where(
            PostViewCount.post_id.in_(select(Post.id).where(_written_by(Post.user_id, user_id)))
        )
    )
    await session.execute(
        update(PostSlug)
        .where(
            PostSlug.post_id.in_(select(Post.id).where(_written_by(Post.user_id, user_id))),
        )
        .values(created_at=_day_of(PostSlug.created_at), updated_at=_day_of(PostSlug.updated_at))
    )
    await session.execute(
        update(Post)
        .where(_written_by(Post.user_id, user_id))
        .values(
            title=_REMOVED_TEXT,
            summary=_REMOVED_TEXT,
            body_markdown="",
            tags=[],
            tag_keys=[],
            language="zh",
            status=PostStatus.UNPUBLISHED,
            # a first publication was public, and may not change (a trigger)
            published_at=func.coalesce(Post.published_at, _day_of(Post.created_at)),
            user_id=REMOVED_OWNER,
            created_at=_day_of(Post.created_at),
            updated_at=_day_of(Post.updated_at),
        )
    )


async def remove_working_copies(session: AsyncSession, user_id: str) -> None:
    await session.execute(
        update(PostWorkingCopy)
        .where(_written_by(PostWorkingCopy.user_id, user_id))
        .values(
            slug="",
            title="",
            summary="",
            body_markdown="",
            tags=[],
            language="zh",
            version=1,
            deleted_at=_day_of(func.coalesce(PostWorkingCopy.deleted_at, func.now())),
            user_id=REMOVED_OWNER,
            created_at=_day_of(PostWorkingCopy.created_at),
            updated_at=_day_of(PostWorkingCopy.updated_at),
        )
    )


async def remove_media(session: AsyncSession, user_id: str) -> None:
    """Unreadable from the commit on; the stored objects are moved later."""
    await session.execute(
        update(Media)
        .where(_written_by(Media.user_id, user_id))
        .values(
            deleted_at=_day_of(func.coalesce(Media.deleted_at, func.now())),
            user_id=REMOVED_OWNER,
            created_at=_day_of(Media.created_at),
            updated_at=_day_of(Media.updated_at),
        )
    )


async def list_unmoved_media(session: AsyncSession) -> Sequence[Media]:
    """Removed images whose objects have not been moved away."""
    query = (
        select(Media)
        .where(_written_by(Media.user_id, REMOVED_OWNER), Media.object_removed_at.is_(None))
        .order_by(Media.id)
    )
    return (await session.scalars(query)).all()


async def record_object_removed(session: AsyncSession, media_id: uuid.UUID, at: datetime) -> None:
    await session.execute(
        update(Media)
        .where(
            _written_by(Media.user_id, REMOVED_OWNER),
            Media.id == media_id,
            Media.object_removed_at.is_(None),
        )
        .values(object_removed_at=at, updated_at=Media.updated_at)
    )


async def list_handles(session: AsyncSession, user_id: str) -> Sequence[str]:
    query = select(AuthorProfile.handle).where(_written_by(AuthorProfile.user_id, user_id))
    return (await session.scalars(query)).all()


async def lock_profile(session: AsyncSession, user_id: str) -> uuid.UUID | None:
    """The id of the account's profile, which nobody can newly follow until the transaction
    ends; None when it has none."""
    statement = select(AuthorProfile.id).where(_written_by(AuthorProfile.user_id, user_id))
    return await session.scalar(statement.with_for_update())


async def delete_profile(session: AsyncSession, user_id: str) -> None:
    await session.execute(delete(AuthorProfile).where(_written_by(AuthorProfile.user_id, user_id)))


async def delete_member(session: AsyncSession, user_id: str) -> None:
    await session.execute(delete(AuthorAccount).where(_written_by(AuthorAccount.user_id, user_id)))


async def retire_handle(session: AsyncSession, handle: str) -> None:
    # to the month only: the exact time is also on what the account's leaving wrote
    month = func.date_trunc("month", func.now())
    await session.execute(
        insert(RetiredHandle)
        .values(handle=handle, created_at=month, updated_at=month)
        .on_conflict_do_nothing()
    )


async def is_handle_retired(session: AsyncSession, handle: str) -> bool:
    """Whether a writer who left had the address: whatever hands addresses out must refuse it."""
    query = select(RetiredHandle.handle).where(RetiredHandle.handle == handle)
    return await session.scalar(query) is not None


# -- export: reads only; nothing above may use `owned_by` --


async def export_posts(
    session: AsyncSession, owner_id: str | None
) -> Sequence[tuple[Post, str | None]]:
    """The writer's posts, each with its current address."""
    query = (
        select(Post, PostSlug.slug)
        .outerjoin(PostSlug, (PostSlug.post_id == Post.id) & PostSlug.is_current)
        .where(owned_by(Post.user_id, owner_id))
        .order_by(Post.id)
    )
    return [(post, slug) for post, slug in await session.execute(query)]


async def export_working_copies(
    session: AsyncSession, owner_id: str | None
) -> Sequence[PostWorkingCopy]:
    query = (
        select(PostWorkingCopy)
        .where(owned_by(PostWorkingCopy.user_id, owner_id), PostWorkingCopy.deleted_at.is_(None))
        .order_by(PostWorkingCopy.id)
    )
    return (await session.scalars(query)).all()


async def export_media(session: AsyncSession, owner_id: str | None) -> Sequence[Media]:
    query = (
        select(Media)
        .where(owned_by(Media.user_id, owner_id), Media.deleted_at.is_(None))
        .order_by(Media.id)
    )
    return (await session.scalars(query)).all()


async def export_reviews(
    session: AsyncSession, owner_id: str | None
) -> dict[uuid.UUID, PostReview]:
    """Where the writer's posts are in review, by post id; the owner's are never reviewed."""
    if owner_id is None:
        return {}
    query = select(PostReview).where(owned_by(PostReview.user_id, owner_id))
    return {review.post_id: review for review in await session.scalars(query)}


async def export_profile(
    session: AsyncSession, owner_id: str | None
) -> dict[str, str | datetime | None]:
    """What readers see of the writer and, of anyone but the site owner, what they proposed in its
    place; every value None where there is nothing."""
    columns: dict[str, SQLColumnExpression[Any]] = {
        "handle": AuthorProfile.handle,
        "name": AuthorProfile.name,
        "bio": AuthorProfile.bio,
    }
    if owner_id is not None:
        columns |= {
            "proposedName": AuthorProfile.proposed_name,
            "proposedBio": AuthorProfile.proposed_bio,
            "proposedAt": AuthorProfile.proposed_at,
            "proposalReason": AuthorProfile.proposal_reason,
        }
    query = select(*columns.values()).where(owned_by(AuthorProfile.user_id, owner_id))
    row = (await session.execute(query)).one_or_none()
    return dict(zip(columns, row or [None] * len(columns), strict=True))


async def export_membership(
    session: AsyncSession, owner_id: str | None
) -> dict[str, str | datetime | None]:
    """Since when they write, what they agreed to and since when they are stopped; nothing, not
    even the names, for the site owner, who is never listed."""
    if owner_id is None:
        return {}
    query = (
        select(AuthorAccount.created_at, AuthorAccount.guidelines_version, WritingStop.stopped_at)
        .outerjoin(WritingStop, WritingStop.user_id == AuthorAccount.user_id)
        .where(AuthorAccount.user_id == owner_id)
    )
    # none when they left since the guard let them in
    row = (await session.execute(query)).one_or_none()
    started_at, guidelines_version, stopped_at = row or (None, None, None)
    return {
        "startedAt": started_at,
        "guidelinesVersion": guidelines_version,
        "stoppedAt": stopped_at,
    }

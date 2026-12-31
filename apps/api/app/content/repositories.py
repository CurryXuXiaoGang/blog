from __future__ import annotations

import uuid
from collections.abc import Sequence
from datetime import datetime

from sqlalchemy import Row, Select, func, select, tuple_, update
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import aliased

from app.content.models import Post, PostSlug, PostStatus, PostWorkingCopy


def _published() -> Select[Post, str]:
    """Published posts, each with its current slug."""
    return (
        select(Post, PostSlug.slug)
        .join(PostSlug, (PostSlug.post_id == Post.id) & PostSlug.is_current)
        .where(Post.status == PostStatus.PUBLISHED)
    )


async def count_published(session: AsyncSession) -> int:
    statement = select(func.count()).select_from(_published().subquery())
    return (await session.execute(statement)).scalar_one()


async def list_published(
    session: AsyncSession, *, offset: int, limit: int
) -> Sequence[Row[Post, str]]:
    statement = (
        _published().order_by(Post.published_at.desc(), Post.id.desc()).offset(offset).limit(limit)
    )
    return (await session.execute(statement)).all()


async def find_published(session: AsyncSession, slug: str) -> Row[Post, str] | None:
    """The published post that uses or once used `slug`, with its current slug."""
    requested = aliased(PostSlug)
    statement = (
        _published().join(requested, requested.post_id == Post.id).where(requested.slug == slug)
    )
    return (await session.execute(statement)).one_or_none()


async def find_neighbour(
    session: AsyncSession, post: Post, *, newer: bool
) -> Row[Post, str] | None:
    """The published post right after (`newer`) or right before `post` in publication order."""
    key = tuple_(Post.published_at, Post.id)
    here = (post.published_at, post.id)
    statement = _published()
    if newer:
        statement = statement.where(key > here).order_by(Post.published_at, Post.id)
    else:
        statement = statement.where(key < here).order_by(Post.published_at.desc(), Post.id.desc())
    return (await session.execute(statement.limit(1))).one_or_none()


async def list_published_versions(
    session: AsyncSession,
) -> Sequence[Row[uuid.UUID, datetime, datetime | None, str]]:
    """What search needs to tell which published posts are new to it, newest first."""
    statement = (
        _published()
        .with_only_columns(Post.id, Post.updated_at, Post.published_at, PostSlug.slug)
        .order_by(Post.published_at.desc(), Post.id.desc())
    )
    return (await session.execute(statement)).all()


async def list_contents(
    session: AsyncSession, ids: Sequence[uuid.UUID]
) -> Sequence[Row[uuid.UUID, str, str, str]]:
    """The content of those of `ids` that are published now, in no particular order."""
    statement = select(Post.id, Post.title, Post.summary, Post.body_markdown).where(
        Post.id.in_(ids), Post.status == PostStatus.PUBLISHED
    )
    return (await session.execute(statement)).all()


# The authoring side: working copies, each with its post and current slug once published.


def _with_public() -> Select[PostWorkingCopy, Post | None, str | None]:
    return (
        select(PostWorkingCopy, Post, PostSlug.slug)
        .outerjoin(Post, Post.id == PostWorkingCopy.id)
        .outerjoin(PostSlug, (PostSlug.post_id == PostWorkingCopy.id) & PostSlug.is_current)
    )


async def count_working_copies(session: AsyncSession) -> int:
    statement = (
        select(func.count())
        .select_from(PostWorkingCopy)
        .where(PostWorkingCopy.deleted_at.is_(None))
    )
    return (await session.execute(statement)).scalar_one()


async def list_working_copies(
    session: AsyncSession, *, offset: int, limit: int
) -> Sequence[Row[PostWorkingCopy, Post | None, str | None]]:
    """Last saved first, deleted drafts left out."""
    statement = (
        _with_public()
        .where(PostWorkingCopy.deleted_at.is_(None))
        .order_by(PostWorkingCopy.updated_at.desc(), PostWorkingCopy.id)
        .offset(offset)
        .limit(limit)
    )
    return (await session.execute(statement)).all()


async def list_draft_addresses(session: AsyncSession) -> Sequence[Row[uuid.UUID, str]]:
    """Id and address, as typed, of every working copy that is not deleted."""
    statement = select(PostWorkingCopy.id, PostWorkingCopy.slug).where(
        PostWorkingCopy.deleted_at.is_(None)
    )
    return (await session.execute(statement)).all()


async def find_working_copy(
    session: AsyncSession, post_id: uuid.UUID
) -> Row[PostWorkingCopy, Post | None, str | None] | None:
    """Also finds a deleted draft; the caller decides what that means."""
    statement = _with_public().where(PostWorkingCopy.id == post_id)
    return (await session.execute(statement)).one_or_none()


async def lock_working_copy(
    session: AsyncSession, post_id: uuid.UUID, *, include_deleted: bool = False
) -> PostWorkingCopy | None:
    """The working copy, locked until the transaction ends, so that writers take turns."""
    statement = select(PostWorkingCopy).where(PostWorkingCopy.id == post_id).with_for_update()
    if not include_deleted:
        statement = statement.where(PostWorkingCopy.deleted_at.is_(None))
    # what was committed while waiting for the lock, not what this session read before
    statement = statement.execution_options(populate_existing=True)
    return (await session.execute(statement)).scalar_one_or_none()


async def post_exists(session: AsyncSession, post_id: uuid.UUID) -> bool:
    statement = select(Post.id).where(Post.id == post_id)
    return (await session.execute(statement)).first() is not None


async def insert_working_copy(
    session: AsyncSession, post_id: uuid.UUID, content: dict[str, str]
) -> bool:
    """False when the id already has a working copy, which is left as it is."""
    statement = (
        insert(PostWorkingCopy)
        .values(id=post_id, **content)
        .on_conflict_do_nothing(index_elements=[PostWorkingCopy.id])
        .returning(PostWorkingCopy.id)
    )
    return (await session.execute(statement)).first() is not None


async def find_slug_owner(session: AsyncSession, slug: str) -> uuid.UUID | None:
    """The post that uses or once used `slug`."""
    statement = select(PostSlug.post_id).where(PostSlug.slug == slug)
    return (await session.execute(statement)).scalar_one_or_none()


async def insert_post(session: AsyncSession, post_id: uuid.UUID, **content: str) -> None:
    """The first publication of a working copy: published, and both times are now."""
    session.add(
        Post(
            id=post_id,
            **content,
            status=PostStatus.PUBLISHED,
            published_at=func.now(),
            updated_at=func.now(),
        )
    )
    await session.flush()


async def update_post(
    session: AsyncSession, post_id: uuid.UUID, *, touch_updated_at: bool, **values: object
) -> None:
    """Write the public content; `updated_at` moves only when readers see something new."""
    statement = (
        update(Post)
        .where(Post.id == post_id)
        .values(
            **values,
            # set once: a row that already has it keeps it
            published_at=func.coalesce(Post.published_at, func.now()),
            # naming the column keeps its onupdate from refreshing it
            updated_at=func.now() if touch_updated_at else Post.updated_at,
        )
    )
    await session.execute(statement)


async def set_current_slug(session: AsyncSession, post_id: uuid.UUID, slug: str) -> None:
    """Make `slug` the post's only current one; a slug it used before is taken up again."""
    # demoted first: a post can have only one current slug at any moment
    await session.execute(
        update(PostSlug)
        .where(PostSlug.post_id == post_id, PostSlug.is_current)
        .values(is_current=False)
    )
    reused = await session.execute(
        update(PostSlug)
        .where(PostSlug.post_id == post_id, PostSlug.slug == slug)
        .values(is_current=True)
        .returning(PostSlug.slug)
    )
    if reused.first() is None:
        await session.execute(insert(PostSlug).values(slug=slug, post_id=post_id, is_current=True))


def is_slug_conflict(error: IntegrityError) -> bool:
    """Whether another post got the slug first; no other integrity error means that."""
    diagnostics = getattr(error.orig, "diag", None)
    return getattr(diagnostics, "constraint_name", None) == "pk_post_slugs"

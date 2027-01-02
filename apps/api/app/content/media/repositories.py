from __future__ import annotations

import uuid
from collections.abc import Sequence
from datetime import datetime, timedelta

from sqlalchemy import Row, and_, func, or_, select
from sqlalchemy import exists as sql_exists
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.sql.elements import ColumnElement

from app.content.media.models import Media
from app.content.models import Post, PostStatus, PostWorkingCopy
from app.core.db.ownership import owned_by
from app.core.writers import REMOVED_OWNER


async def find(session: AsyncSession, media_id: uuid.UUID, *, owner_id: str | None) -> Media | None:
    statement = select(Media).where(Media.id == media_id, owned_by(Media.user_id, owner_id))
    return (await session.execute(statement)).scalar_one_or_none()


async def exists(session: AsyncSession, media_id: uuid.UUID) -> bool:
    """Whether anyone's image, deleted or not, holds the id."""
    statement = select(Media.id).where(Media.id == media_id)
    return (await session.execute(statement)).first() is not None


async def lock(session: AsyncSession, media_id: uuid.UUID, *, owner_id: str | None) -> Media | None:
    """The image as it now is, locked until the transaction ends: deleting and restoring take
    turns."""
    statement = (
        select(Media)
        .where(Media.id == media_id, owned_by(Media.user_id, owner_id))
        .with_for_update()
    )
    return (
        await session.execute(statement.execution_options(populate_existing=True))
    ).scalar_one_or_none()


def _listed(deleted_after: datetime) -> ColumnElement[bool]:
    """In use, or deleted and still restorable."""
    return or_(Media.deleted_at.is_(None), Media.deleted_at >= deleted_after)


async def count_listed(
    session: AsyncSession, *, owner_id: str | None, deleted_after: datetime
) -> int:
    statement = (
        select(func.count())
        .select_from(Media)
        .where(owned_by(Media.user_id, owner_id), _listed(deleted_after))
    )
    return (await session.execute(statement)).scalar_one()


async def list_listed(
    session: AsyncSession,
    *,
    owner_id: str | None,
    deleted_after: datetime,
    offset: int,
    limit: int,
) -> Sequence[Media]:
    """Last uploaded first."""
    statement = (
        select(Media)
        .where(owned_by(Media.user_id, owner_id), _listed(deleted_after))
        .order_by(Media.created_at.desc(), Media.id)
        .offset(offset)
        .limit(limit)
    )
    return (await session.execute(statement)).scalars().all()


def reference(media_id: uuid.UUID) -> str:
    """What a post's text contains when it refers to the image, for readers and author alike."""
    return f"/media/{media_id.hex}"


async def find_public_referrers(
    session: AsyncSession, media_ids: Sequence[uuid.UUID], *, owner_id: str | None
) -> Sequence[Row[uuid.UUID, str, str, str]]:
    """Id, title, body and language of the public versions that refer to any of the images."""
    statement = select(Post.id, Post.title, Post.body_markdown, Post.language).where(
        owned_by(Post.user_id, owner_id),
        Post.status == PostStatus.PUBLISHED,
        or_(*(Post.body_markdown.contains(reference(media_id)) for media_id in media_ids)),
    )
    return (await session.execute(statement)).all()


async def find_working_referrers(
    session: AsyncSession,
    media_ids: Sequence[uuid.UUID],
    *,
    owner_id: str | None,
    also: Sequence[uuid.UUID],
) -> Sequence[Row[uuid.UUID, str, str, str]]:
    """Id, title, body and language of the working copies that refer to any of the images, and of
    those of the posts in `also`; last saved first."""
    body = PostWorkingCopy.body_markdown
    statement = (
        select(PostWorkingCopy.id, PostWorkingCopy.title, body, PostWorkingCopy.language)
        .where(
            owned_by(PostWorkingCopy.user_id, owner_id),
            PostWorkingCopy.deleted_at.is_(None),
            or_(
                PostWorkingCopy.id.in_(also),
                *(body.contains(reference(media_id)) for media_id in media_ids),
            ),
        )
        .order_by(PostWorkingCopy.updated_at.desc(), PostWorkingCopy.id)
    )
    return (await session.execute(statement)).all()


async def find_public(session: AsyncSession, media_id: uuid.UUID) -> Media | None:
    """The image, if it is not deleted and what readers see of some post of its writer's refers
    to it."""
    referred_to = sql_exists().where(
        # NULL, the site owner, matches NULL
        Post.user_id.is_not_distinct_from(Media.user_id),
        Post.status == PostStatus.PUBLISHED,
        Post.body_markdown.contains(reference(media_id)),
    )
    statement = select(Media).where(Media.id == media_id, Media.deleted_at.is_(None), referred_to)
    return (await session.execute(statement)).scalar_one_or_none()


async def find_in_use(
    session: AsyncSession, media_ids: set[uuid.UUID], *, owner_id: str | None
) -> Sequence[Media]:
    """Those of `media_ids` that are the writer's and not deleted."""
    statement = select(Media).where(
        Media.id.in_(media_ids), owned_by(Media.user_id, owner_id), Media.deleted_at.is_(None)
    )
    return (await session.execute(statement)).scalars().all()


async def find_owned_in_use(
    session: AsyncSession, wanted: set[tuple[uuid.UUID, str | None]]
) -> Sequence[Media]:
    """Those of the (id, writer) pairs that are that writer's image and not deleted."""
    pairs = or_(
        *(and_(Media.id == media_id, owned_by(Media.user_id, owner)) for media_id, owner in wanted)
    )
    statement = select(Media).where(pairs, Media.deleted_at.is_(None))
    return (await session.execute(statement)).scalars().all()


async def count_created_since(
    session: AsyncSession, since: datetime, *, owner_id: str | None
) -> int:
    """Deleted or not: each was an upload."""
    statement = (
        select(func.count())
        .select_from(Media)
        .where(owned_by(Media.user_id, owner_id), Media.created_at >= since)
    )
    return (await session.execute(statement)).scalar_one()


async def stored_bytes(
    session: AsyncSession, *, deleted_after: datetime, owner_id: str | None
) -> int:
    """Of the writer's images in use and of those that can still be restored."""
    statement = select(func.coalesce(func.sum(Media.size_bytes), 0)).where(
        owned_by(Media.user_id, owner_id), _listed(deleted_after)
    )
    return (await session.execute(statement)).scalar_one()


async def stored_bytes_guests(session: AsyncSession, *, deleted_after: datetime) -> int:
    """The same over every account but the site owner's, as a total only."""
    # leaving writes the start of the day, up to a day before the deletion itself
    left = and_(Media.user_id == REMOVED_OWNER, _listed(deleted_after - timedelta(days=1)))
    statement = select(func.coalesce(func.sum(Media.size_bytes), 0)).where(
        Media.user_id.is_not(None), or_(_listed(deleted_after), left)
    )
    return (await session.execute(statement)).scalar_one()

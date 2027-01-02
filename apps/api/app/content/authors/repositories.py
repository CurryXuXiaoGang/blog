from __future__ import annotations

import uuid
from collections.abc import Mapping, Sequence
from datetime import datetime

from sqlalchemy import (
    ColumnElement,
    Row,
    Select,
    Text,
    and_,
    exists,
    func,
    literal,
    or_,
    select,
    update,
)
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import undefer_group

from app.content.authors.models import AuthorProfile
from app.content.interactions.models import PostViewCount
from app.content.models import Post, PostStatus
from app.core.db.ownership import same_owner
from app.core.writers import AuthorAccount


def _with_post_counts() -> Select[AuthorProfile, int]:
    """Each profile with how many published posts it has."""
    return (
        select(AuthorProfile, func.count(Post.id))
        .outerjoin(
            Post,
            # NULL, the site owner, matches NULL
            same_owner(Post.user_id, AuthorProfile.user_id) & (Post.status == PostStatus.PUBLISHED),
        )
        .group_by(AuthorProfile.id)
    )


async def list_published_authors(session: AsyncSession) -> Sequence[Row[AuthorProfile, int]]:
    """Those with a published post: the site owner first, then by first publication."""
    statement = (
        _with_post_counts()
        .having(func.count(Post.id) > 0)
        .order_by(
            AuthorProfile.user_id.is_not(None),
            func.min(Post.published_at),
            AuthorProfile.handle,
        )
    )
    return (await session.execute(statement)).all()


async def find_author(session: AsyncSession, handle: str) -> Row[AuthorProfile, int] | None:
    """None also for a writer with no published post: their page opens with their first one."""
    statement = (
        _with_post_counts()
        .where(AuthorProfile.handle == handle)
        # the site owner's page is there with no post at all
        .having(or_(AuthorProfile.user_id.is_(None), func.count(Post.id) > 0))
    )
    return (await session.execute(statement)).one_or_none()


async def sum_views(session: AsyncSession, user_id: str | None) -> int:
    """How often the writer's published posts have been read; NULL is the site owner."""
    statement = (
        select(func.coalesce(func.sum(PostViewCount.views), 0))
        .join(Post, Post.id == PostViewCount.post_id)
        .where(
            same_owner(Post.user_id, literal(user_id, Text)), Post.status == PostStatus.PUBLISHED
        )
    )
    # PostgreSQL sums bigint into numeric
    return int((await session.execute(statement)).scalar_one())


async def find_profile(session: AsyncSession, user_id: str | None) -> AuthorProfile | None:
    """The writer's own; NULL is the site owner."""
    statement = select(AuthorProfile).where(AuthorProfile.user_id.is_not_distinct_from(user_id))
    return await session.scalar(statement)


async def find_own_profile(
    session: AsyncSession, user_id: str | None, *, lock: bool = False
) -> AuthorProfile | None:
    """With what waits for the site owner, as the row is now; `lock` holds the row until the
    transaction ends."""
    statement = (
        select(AuthorProfile)
        .where(AuthorProfile.user_id.is_not_distinct_from(user_id))
        .options(undefer_group("proposal"))
        .execution_options(populate_existing=True)
    )
    return await session.scalar(statement.with_for_update() if lock else statement)


async def find_profile_by_id(
    session: AsyncSession, profile_id: uuid.UUID, *, lock: bool = False
) -> AuthorProfile | None:
    """As `find_own_profile`, by the id the site owner knows a profile by."""
    statement = (
        select(AuthorProfile)
        .where(AuthorProfile.id == profile_id)
        .options(undefer_group("proposal"))
        .execution_options(populate_existing=True)
    )
    return await session.scalar(statement.with_for_update() if lock else statement)


def _waits_for_the_owner() -> ColumnElement[bool]:
    """A proposal that waits, of a writer still listed: taking somebody off the list by hand
    leaves their profile behind, and nobody could decide on it."""
    return and_(
        AuthorProfile.proposed_at.is_not(None),
        AuthorProfile.user_id.in_(select(AuthorAccount.user_id)),
    )


async def count_proposals(session: AsyncSession) -> int:
    statement = select(func.count()).select_from(AuthorProfile).where(_waits_for_the_owner())
    return (await session.execute(statement)).scalar_one()


async def list_proposals(
    session: AsyncSession, *, offset: int, limit: int
) -> Sequence[AuthorProfile]:
    """First proposed first."""
    statement = (
        select(AuthorProfile)
        .where(_waits_for_the_owner())
        .options(undefer_group("proposal"))
        .order_by(AuthorProfile.proposed_at, AuthorProfile.id)
        .offset(offset)
        .limit(limit)
    )
    return (await session.scalars(statement)).all()


async def has_been_published(session: AsyncSession, user_id: str) -> bool:
    """Whether any post of the writer's was ever public, whatever became of it (design D2)."""
    return bool(await session.scalar(select(exists().where(Post.user_id == user_id))))


async def update_profile(
    session: AsyncSession, profile_id: uuid.UUID, values: Mapping[str, str | datetime | None]
) -> None:
    statement = update(AuthorProfile).where(AuthorProfile.id == profile_id)
    await session.execute(statement.values(dict(values)))


async def names_of_others(session: AsyncSession, profile_id: uuid.UUID | None) -> Sequence[str]:
    """The public and the waiting pen names of every other profile, the site owner's included."""
    # by profile id: the owner's account id is NULL, which no `user_id != ...` matches
    others = AuthorProfile.id.is_distinct_from(profile_id)  # None: all of them
    statement = select(AuthorProfile.name).where(others)
    waiting = select(AuthorProfile.proposed_name).where(
        others, AuthorProfile.proposed_at.is_not(None)
    )
    return (await session.scalars(statement.union_all(waiting))).all()


async def is_name_used(session: AsyncSession, name: str) -> bool:
    used = exists().where(func.lower(AuthorProfile.name) == func.lower(name))
    return bool(await session.scalar(select(used)))


async def is_handle_used(session: AsyncSession, handle: str) -> bool:
    return bool(await session.scalar(select(exists().where(AuthorProfile.handle == handle))))


async def add_profile(
    session: AsyncSession, user_id: str, *, handle: str, name: str, bio: str
) -> AuthorProfile:
    """IntegrityError, with the transaction still good, when somebody has the name or the address;
    while who has it is just leaving, this waits for that."""
    profile = AuthorProfile(user_id=user_id, handle=handle, name=name, bio=bio)
    async with session.begin_nested():
        session.add(profile)
    return profile


def _broken_constraint(error: IntegrityError) -> str | None:
    return getattr(getattr(error.orig, "diag", None), "constraint_name", None)


def is_name_conflict(error: IntegrityError) -> bool:
    """Whether another author has the name; no other integrity error means that."""
    return _broken_constraint(error) in (
        "uq_author_profiles_lower_name",
        "uq_author_profiles_lower_proposed_name",
    )


def is_handle_conflict(error: IntegrityError) -> bool:
    """Whether another author has the page address."""
    return _broken_constraint(error) == "uq_author_profiles_handle"

"""Following authors. Nobody but the reader is ever told who follows whom."""

from __future__ import annotations

from datetime import UTC, datetime

from sqlalchemy.ext.asyncio import AsyncSession

from app.content import services
from app.content.authors.models import AuthorProfile
from app.content.authors.service import HANDLE
from app.content.follows import repositories
from app.content.follows.schemas import (
    FollowedAuthor,
    FollowedPostPage,
    FollowPage,
    FollowState,
)
from app.core.auth import Identity
from app.core.errors import ConflictError, NotFoundError, TooManyRequestsError
from app.core.quota import KeyedWindowCounter
from app.core.readers import begin_write, ensure_reader, find_reader, refresh_nickname

# the same as the home page's
_POSTS_A_PAGE = 10


def check_rate(
    user_id: str, now: datetime, *, per_minute: KeyedWindowCounter, per_day: KeyedWindowCounter
) -> None:
    # in this order, so that what the minute refuses takes nothing from the day's allowance
    seconds = per_minute.take(user_id, now) or per_day.take(user_id, now)
    if seconds:
        raise TooManyRequestsError("Too many requests", seconds, extra={"code": "follows_busy"})


async def _followable(session: AsyncSession, handle: str, *, lock: bool) -> AuthorProfile:
    """An author with nothing published answers as one who never was."""
    # anything else cannot be stored, and PostgreSQL rejects NUL in a query parameter
    profile = (
        await repositories.find_profile(session, handle, lock=lock)
        if HANDLE.fullmatch(handle)
        else None
    )
    if profile is None or not await repositories.count_published(session, profile.user_id):
        raise NotFoundError("作者不存在", headers={"Cache-Control": "no-store"})
    return profile


async def get_state(
    session: AsyncSession, user_id: str, own_id: str | None, handle: str
) -> FollowState:
    """`own_id` is the reader as an author: None for the site owner."""
    profile = await _followable(session, handle, lock=False)
    return FollowState(
        following=await repositories.is_following(session, user_id, profile.id),
        is_self=profile.user_id == own_id,
    )


async def set_following(
    session: AsyncSession, identity: Identity, own_id: str | None, handle: str, following: bool
) -> FollowState:
    await begin_write(session, identity.sub)
    if not following:
        # a cancel never makes a reader, and never tells whether there is such an author
        if reader := await find_reader(session, identity.sub):
            await refresh_nickname(session, reader, identity)
        if HANDLE.fullmatch(handle):
            await repositories.remove_follow(session, identity.sub, handle)
        await session.commit()
        return FollowState(following=False, is_self=False)
    profile = await _followable(session, handle, lock=True)
    if profile.user_id == own_id:
        raise ConflictError("不能关注自己", extra={"code": "follow_self"})
    await ensure_reader(session, identity)
    await repositories.add_follow(session, identity.sub, profile.id)
    await session.commit()
    return FollowState(following=True, is_self=False)


async def list_followed(
    session: AsyncSession, user_id: str, *, page: int, page_size: int
) -> FollowPage:
    total = await repositories.count_followed(session, user_id)
    offset = (page - 1) * page_size
    # past the end there is nothing to fetch, and a huge page would overflow the database offset
    rows = (
        await repositories.list_followed(session, user_id, offset=offset, limit=page_size)
        if offset < total
        else []
    )
    return FollowPage(
        items=[
            FollowedAuthor(
                handle=handle, name=name, followed_at=at.astimezone(UTC), published=published
            )
            for handle, name, at, published in rows
        ],
        page=page,
        page_size=page_size,
        total=total,
    )


async def list_followed_posts(
    session: AsyncSession,
    user_id: str,
    *,
    page: int,
    public_site_url: str,
    with_views: bool,
    with_likes: bool,
) -> FollowedPostPage:
    """The public list, narrowed to the authors the reader follows."""
    posts = await services.list_posts(
        session,
        page=page,
        page_size=_POSTS_A_PAGE,
        public_site_url=public_site_url,
        # follows are off without profiles, so there are profiles here
        with_authors=True,
        with_views=with_views,
        with_likes=with_likes,
        followed_by=user_id,
    )
    return FollowedPostPage(
        items=posts.items,
        page=page,
        page_size=posts.page_size,
        total=posts.total,
        followed=await repositories.count_followed(session, user_id),
    )

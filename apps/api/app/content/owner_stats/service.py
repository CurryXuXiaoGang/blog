"""What the site owner's console is told (owner-stats)."""

from __future__ import annotations

from collections.abc import Sequence
from datetime import UTC, datetime, timedelta

from sqlalchemy.ext.asyncio import AsyncSession

from app.content.authors.repositories import count_proposals, find_profile, list_proposals
from app.content.owner_stats import repositories
from app.content.owner_stats.schemas import (
    AccountDetail,
    AccountNumbers,
    Accounts,
    DayViews,
    Moment,
    Overview,
    OwnerTodo,
    TodoPost,
    TodoProfile,
    TopPost,
)
from app.content.review.repositories import (
    count_submissions,
    list_submissions,
    submission_times,
)
from app.content.review.service import listed
from app.content.services import NO_PEN_NAME
from app.core.quota import day_start
from app.core.writers import KEPT_OWNER, REMOVED_OWNER

_TOP_POSTS = 5
_LATEST = 50
# they stand where a departed writer's id stood, and are nobody's account
_MARKERS = (REMOVED_OWNER, KEPT_OWNER)


async def overview(session: AsyncSession, days: int, now: datetime) -> Overview:
    """The `days` Asia/Shanghai days up to yesterday; none before the first total."""
    today = day_start(now).date()
    since = await repositories.first_view_day(session)
    # without a total there is no day to report, only the posts' own counts
    start = max(since or today, today - timedelta(days=days))
    totals = await repositories.views_by_day(session, start, today)
    dates = (start + timedelta(days=offset) for offset in range((today - start).days))
    daily = [DayViews(date=day, views=totals.get(day, 0)) for day in dates]
    top = await repositories.top_posts(session, _TOP_POSTS)
    return Overview(
        daily=daily,
        since=since,
        views=sum(day.views for day in daily),
        top_posts=[TopPost(title=title, views=views) for title, views in top],
    )


async def _numbers(session: AsyncSession, account_id: str, owner_id: str) -> AccountNumbers:
    published = 0
    if account_id not in _MARKERS:
        # the owner's posts are stored under NULL
        writer = None if account_id == owner_id else account_id
        published = await repositories.count_published(session, writer)
    return AccountNumbers(
        published_posts=published,
        likes_and_favorites=await repositories.count_reactions(session, account_id),
    )


# a few queries for each of at most 50 accounts, asked by one person
async def accounts(session: AsyncSession, ids: Sequence[str], owner_id: str) -> Accounts:
    return Accounts(
        users={account_id: await _numbers(session, account_id, owner_id) for account_id in ids}
    )


async def account(session: AsyncSession, account_id: str, owner_id: str) -> AccountDetail:
    numbers = await _numbers(session, account_id, owner_id)
    pen_name: str | None = None
    times: Sequence[datetime | None] = []
    if account_id not in _MARKERS:
        writer = None if account_id == owner_id else account_id
        profile = await find_profile(session, writer)
        pen_name = profile.name if profile else None
        times = await repositories.publication_times(session, writer, _LATEST)
    return AccountDetail(
        pen_name=pen_name,
        published_posts=numbers.published_posts,
        likes_and_favorites=numbers.likes_and_favorites,
        # the check constraint gives every published post its time
        published=[Moment(at=at) for at in times if at],
        # nobody reviews the owner's own posts, and a marker is on no list of writers
        pending=[Moment(at=at) for at in await submission_times(session, account_id)],
    )


async def todo(session: AsyncSession) -> OwnerTodo:
    """The oldest of what waits: the same as the site owner's lists show."""
    posts = []
    for row in await list_submissions(session, offset=0, limit=_LATEST):
        item = listed(row)
        posts.append(
            TodoPost(
                id=item.submission_id,
                title=item.title,
                pen_name=item.pen_name or NO_PEN_NAME,
                submitted_at=item.submitted_at,
                is_update=item.is_update,
            )
        )
    profiles = []
    for profile in await list_proposals(session, offset=0, limit=_LATEST):
        # only waiting ones are listed, and the check constraint gives those a name and a time
        assert profile.proposed_name is not None and profile.proposed_at
        profiles.append(
            TodoProfile(
                pen_name=profile.name,
                proposed_pen_name=profile.proposed_name,
                submitted_at=profile.proposed_at.astimezone(UTC),
            )
        )
    return OwnerTodo(
        posts=posts,
        posts_total=await count_submissions(session),
        profiles=profiles,
        profiles_total=await count_proposals(session),
    )

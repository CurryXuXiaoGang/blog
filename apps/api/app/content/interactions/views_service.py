"""Post view counts (design D8, D15). Nothing about a reader is stored or logged."""

from __future__ import annotations

import hashlib
import hmac
import logging
import re
import secrets
import uuid
from asyncio import sleep
from collections.abc import Callable
from datetime import date, datetime

from sqlalchemy.ext.asyncio import AsyncSession

from app.content import repositories as posts
from app.content.interactions import repositories
from app.content.interactions.schemas import ViewStats
from app.content.services import SLUG
from app.core.errors import NotFoundError, TooManyRequestsError
from app.core.quota import (
    KeyedWindowCounter,
    WindowCounter,
    day_start,
    seconds_to_next_day,
)

logger = logging.getLogger(__name__)

_BOT = re.compile(r"bot|spider|crawler|slurp", re.IGNORECASE)


class ViewDedupe:
    """Who has been counted today, as digests under a salt that lasts that day; held in the
    process, so a restart counts them once more. `expire` drops them when the day is over."""

    def __init__(self, max_keys: int = 50_000) -> None:
        self.max_keys = max_keys
        self._day: date | None = None
        self._salt = b""
        self._seen: set[bytes] = set()
        self._reported_full = False

    def first_today(self, ip: str, user_agent: str, post_id: uuid.UUID, now: datetime) -> bool:
        """True the first time today, and remembered. Nothing is awaited here, so of two
        requests arriving together only one is the first."""
        day = day_start(now).date()
        if day != self._day:
            self._day, self._salt = day, secrets.token_bytes(32)
            self._seen.clear()
            self._reported_full = False
        key = hmac.digest(self._salt, f"{ip}\0{user_agent}\0{post_id}".encode(), hashlib.sha256)
        if key in self._seen:
            return False
        if len(self._seen) >= self.max_keys:
            if not self._reported_full:
                logger.warning("view dedupe is full: new readers are not counted until tomorrow")
                self._reported_full = True
            return False
        self._seen.add(key)
        return True

    def expire(self, now: datetime) -> None:
        """Drops the digests and their salt once their day is over."""
        if day_start(now).date() != self._day:
            self._day, self._salt = None, b""
            self._seen.clear()


async def run_expiry(
    clock: Callable[[], datetime], dedupe: ViewDedupe, per_address: KeyedWindowCounter
) -> None:
    """Every minute, and when the day turns, drops what is no longer needed, whether or not
    anybody asks again; until cancelled. No error of a pass ends it (design D39)."""
    while True:
        # at least a second: in the last one before midnight there are 0 whole seconds left
        await sleep(max(1, min(60, seconds_to_next_day(clock()))))
        try:
            now = clock()
            dedupe.expire(now)
            per_address.expire(now)
        except Exception as error:
            logger.error("views: expiry failed error=%s", type(error).__name__)


def check_rate(
    ip: str, now: datetime, *, per_address: KeyedWindowCounter, site: WindowCounter
) -> None:
    # in this order, so that what one address is refused takes nothing from everybody's allowance
    seconds = per_address.take(ip, now) or site.take(now)
    if seconds:
        raise TooManyRequestsError("Too many requests", seconds, extra={"code": "views_busy"})


async def _published_id(session: AsyncSession, slug: str) -> uuid.UUID:
    # anything else cannot be stored, and PostgreSQL rejects NUL in a query parameter
    row = await posts.find_published(session, slug) if SLUG.fullmatch(slug) else None
    if row is None:
        # the same answer as reading the post gives, for unknown, draft and unpublished alike
        raise NotFoundError("文章不存在", headers={"Cache-Control": "no-store"})
    return row[0].id


async def get_stats(session: AsyncSession, slug: str) -> ViewStats:
    post_id = await _published_id(session, slug)
    return ViewStats(views=await repositories.find_views(session, post_id))


async def record_view(
    session: AsyncSession,
    slug: str,
    *,
    ip: str,
    user_agent: str,
    clock: Callable[[], datetime],
    dedupe: ViewDedupe,
) -> None:
    post_id = await _published_id(session, slug)
    # the clock is read after the lookup, with nothing awaited before the digest is kept: the day
    # may have turned, and been cleared, while it ran
    if _BOT.search(user_agent) or not dedupe.first_today(ip, user_agent, post_id, clock()):
        return
    await repositories.add_view(session, post_id)
    await session.commit()

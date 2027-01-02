"""What the site owner does with any post that has been public."""

from __future__ import annotations

import logging
import uuid
from collections.abc import AsyncGenerator, Callable
from contextlib import asynccontextmanager
from datetime import UTC, datetime
from typing import Literal

from sqlalchemy.exc import DBAPIError
from sqlalchemy.ext.asyncio import AsyncSession

from app.content import repositories as content_repositories
from app.content import services
from app.content.admin_service import (
    AdminService,
    post_not_found,
    try_again,
    unless_writer_leaving,
)
from app.content.authors.repositories import count_proposals
from app.content.models import Post, PostStatus
from app.content.review import service as review_service
from app.content.review.repositories import count_submissions
from app.content.review.service import decided_soon
from app.content.site_admin import repositories
from app.content.site_admin.schemas import (
    SiteOverview,
    SitePost,
    SitePostPage,
    SiteWriter,
    SiteWriterPage,
    Stopped,
)
from app.core.db.repositories import limit_lock_waits, waited_too_long
from app.core.errors import ConflictError, NotFoundError
from app.core.quota.limits import MAX_WRITERS
from app.core.readers import lock_account
from app.core.writers import (
    KEPT_OWNER,
    count_writers,
    lock_stops,
    resume_writing,
    stop_writing,
)

logger = logging.getLogger(__name__)

# said when what holds a lock is not known
_BUSY = "有别的操作正在处理，请稍后再试"


def _listed(post: Post, slug: str | None, pen_name: str | None, public_site_url: str) -> SitePost:
    assert post.published_at  # the published_at_set constraint covers both statuses listed
    author: Literal["owner", "writer", "anonymous"] = "writer"
    if post.user_id is None:
        author = "owner"
    elif post.user_id == KEPT_OWNER:
        author = "anonymous"
    published = post.status == PostStatus.PUBLISHED
    return SitePost(
        id=post.id,
        title=post.title,
        pen_name=pen_name,
        author=author,
        status="published" if published else "unpublished",
        published_at=post.published_at.astimezone(UTC),
        public_url=services.public_url(public_site_url, slug) if published and slug else None,
    )


def _log(
    action: Literal["take_down", "restore", "stop_writing", "resume_writing"],
    internal_id: uuid.UUID | None,
) -> None:
    # nothing of the account, the title, the reason or the time of a stop; one who has left has no
    # profile, so no id either
    if internal_id is None:
        logger.info("site_admin action=%s", action)
    else:
        logger.info("site_admin action=%s id=%s", action, internal_id)


def _writer_not_found() -> NotFoundError:
    return NotFoundError("作者不存在", extra={"code": "not_found"})


class SiteAdminService:
    def __init__(
        self, session: AsyncSession, *, public_site_url: str, clock: Callable[[], datetime]
    ) -> None:
        self.session = session
        self.public_site_url = public_site_url
        self.clock = clock

    async def overview(self) -> SiteOverview:
        return SiteOverview(
            pending_posts=await count_submissions(self.session),
            pending_profiles=await count_proposals(self.session),
        )

    async def list_posts(self, page: int, page_size: int) -> SitePostPage:
        total = await repositories.count_public(self.session)
        offset = (page - 1) * page_size
        # past the end there is nothing to fetch, and a huge page would overflow the database offset
        rows = (
            await repositories.list_public(self.session, offset=offset, limit=page_size)
            if offset < total
            else []
        )
        return SitePostPage(
            items=[_listed(*row, self.public_site_url) for row in rows],
            page=page,
            page_size=page_size,
            total=total,
        )

    async def take_down(self, post_id: uuid.UUID, reason: str | None) -> None:
        """Take the post away from readers, whoever wrote it."""
        # a writer who leaves meanwhile makes the post anonymous: then it is taken down as that
        for _ in range(2):
            async with decided_soon(self.session):
                writer = AdminService(
                    self.session,
                    public_site_url=self.public_site_url,
                    owner_id=await self._owner_of(post_id),
                    clock=self.clock,
                )
                if await writer.take_down(post_id, reason):
                    _log("take_down", post_id)
                    return
                await self.session.rollback()
        raise post_not_found()

    async def restore(self, post_id: uuid.UUID) -> None:
        """Make an anonymous post public again: nobody else could, and a mistake must not stay."""
        async with decided_soon(self.session):
            if await self._owner_of(post_id) != KEPT_OWNER:
                raise _not_restorable()
            # two restores, or a restore and a takedown, take turns
            copy = await content_repositories.lock_working_copy(
                self.session, post_id, owner_id=KEPT_OWNER
            )
            if copy is None:
                raise post_not_found()
            row = await content_repositories.find_working_copy(
                self.session, post_id, owner_id=KEPT_OWNER
            )
            assert row and row[1]  # locked above, and it has been public
            if row[1].status != PostStatus.UNPUBLISHED:
                raise _not_restorable()
            await content_repositories.update_post(
                self.session, post_id, touch_updated_at=False, status=PostStatus.PUBLISHED
            )
            await self.session.commit()
        _log("restore", post_id)

    async def list_writers(self, page: int, page_size: int) -> SiteWriterPage:
        """Those on the list, then those who were stopped and have left, in one run of pages."""
        listed = await count_writers(self.session)
        total = listed + await repositories.count_departed_stops(self.session)
        offset = (page - 1) * page_size
        items: list[SiteWriter] = []
        if offset < min(listed, total):
            rows = await repositories.list_writers(self.session, offset=offset, limit=page_size)
            items = [
                SiteWriter(
                    profile_id=profile_id,
                    name=name,
                    handle=handle,
                    since=since.astimezone(UTC),
                    posts=posts,
                    stopped_at=stopped_at and stopped_at.astimezone(UTC),
                )
                for profile_id, name, handle, since, posts, stopped_at in rows
            ]
        if offset < total and len(items) < page_size:
            departed = await repositories.list_departed_stops(
                self.session, offset=max(offset - listed, 0), limit=page_size - len(items)
            )
            items += [
                SiteWriter(
                    profile_id=None,
                    name=None,
                    handle=None,
                    since=None,
                    posts=None,
                    stopped_at=stopped_at.astimezone(UTC),
                )
                for stopped_at in departed
            ]
        return SiteWriterPage(
            items=items,
            page=page,
            page_size=page_size,
            total=total,
            listed=listed,
            limit=MAX_WRITERS,
        )

    async def stop(self, profile_id: uuid.UUID) -> Stopped:
        """Keep one writer from writing, from now; their public posts stay.

        The locks are taken here, one at a time and in `stop_writing`'s order, so that the answer
        can say which of them was not to be had (design D7)."""
        await limit_lock_waits(self.session, review_service.LOCK_SECONDS)
        user_id = await repositories.find_account(self.session, profile_id)
        if user_id is None:
            raise _writer_not_found()
        async with unless_writer_leaving(self.session):
            await lock_account(self.session, user_id)
        async with self._unless_held("还没有停掉：这位作者有操作没做完，请稍后再试", "writer_busy"):
            await lock_stops(self.session, user_id, exclusive=True)
        async with self._unless_held(_BUSY, "review_busy"):
            stopped_at = await stop_writing(self.session, user_id, self.clock())
            if stopped_at is None:
                raise _writer_not_found()
            await self.session.commit()
        _log("stop_writing", profile_id)
        return Stopped(stopped_at=stopped_at.astimezone(UTC))

    async def resume(self, stopped_at: datetime) -> None:
        """Let back whoever was stopped at this time, whether or not they have left since."""
        await limit_lock_waits(self.session, review_service.LOCK_SECONDS)
        user_id = await repositories.find_stopped_account(self.session, stopped_at)
        if user_id is None:
            raise _writer_not_found()
        # before the profile is looked for, which leaving would remove in between
        async with unless_writer_leaving(self.session):
            await lock_account(self.session, user_id)
        async with self._unless_held(_BUSY, "review_busy"):
            profile_id = await repositories.find_profile_id(self.session, user_id)
            if not await resume_writing(self.session, stopped_at):
                raise _writer_not_found()
            await self.session.commit()
        _log("resume_writing", profile_id)

    @asynccontextmanager
    async def _unless_held(self, message: str, code: str) -> AsyncGenerator[None]:
        try:
            yield
        except DBAPIError as error:
            if not waited_too_long(error):
                raise
            await self.session.rollback()
            raise try_again(message, code) from None

    async def _owner_of(self, post_id: uuid.UUID) -> str | None:
        row = await repositories.find_owner(self.session, post_id)
        if row is None:
            raise post_not_found()
        return row[0]


def _not_restorable() -> ConflictError:
    # a sentence the writing pages already have: they go by the code
    return ConflictError("提交的内容不符合要求", extra={"code": "not_restorable"})

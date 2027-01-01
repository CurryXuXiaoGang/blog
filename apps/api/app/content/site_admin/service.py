"""What the site owner does with any post that has been public."""

from __future__ import annotations

import logging
import uuid
from collections.abc import Callable
from datetime import UTC, datetime
from typing import Literal

from sqlalchemy.ext.asyncio import AsyncSession

from app.content import repositories as content_repositories
from app.content import services
from app.content.admin_service import AdminService, post_not_found
from app.content.authors.repositories import count_proposals
from app.content.models import Post, PostStatus
from app.content.review.repositories import count_submissions
from app.content.review.service import decided_soon
from app.content.site_admin import repositories
from app.content.site_admin.schemas import SiteOverview, SitePost, SitePostPage
from app.core.errors import ConflictError
from app.core.writers import KEPT_OWNER

logger = logging.getLogger(__name__)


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


def _log(action: Literal["take_down", "restore"], post_id: uuid.UUID) -> None:
    # nothing of the account, the title or the reason
    logger.info("site_admin action=%s id=%s", action, post_id)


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

    async def _owner_of(self, post_id: uuid.UUID) -> str | None:
        row = await repositories.find_owner(self.session, post_id)
        if row is None:
            raise post_not_found()
        return row[0]


def _not_restorable() -> ConflictError:
    # a sentence the writing pages already have: they go by the code
    return ConflictError("提交的内容不符合要求", extra={"code": "not_restorable"})

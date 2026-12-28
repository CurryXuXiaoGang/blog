"""What the author reads and writes: the working copy, seen next to what readers see."""

from __future__ import annotations

import uuid
from datetime import UTC

from sqlalchemy.ext.asyncio import AsyncSession

from app.content import repositories, services
from app.content.admin_schemas import AdminPost, AdminPostPage, AdminPostSummary, CreateInput
from app.content.models import Post, PostStatus, PostWorkingCopy
from app.core.errors import ConflictError, GoneError, NotFoundError


def _has_unpublished_changes(copy: PostWorkingCopy, post: Post, public_slug: str | None) -> bool:
    # publishing trims the three short fields and copies the body as it is
    edited = (copy.title.strip(), copy.summary.strip(), copy.slug.strip(), copy.body_markdown)
    return edited != (post.title, post.summary, public_slug, post.body_markdown)


class AdminService:
    def __init__(self, session: AsyncSession, *, public_site_url: str) -> None:
        self.session = session
        self.public_site_url = public_site_url

    def _summary(
        self, copy: PostWorkingCopy, post: Post | None, public_slug: str | None
    ) -> AdminPostSummary:
        status = PostStatus(post.status) if post else PostStatus.DRAFT
        return AdminPostSummary(
            id=copy.id,
            status=status,
            version=copy.version,
            slug=copy.slug,
            title=copy.title,
            summary=copy.summary,
            has_unpublished_changes=post is not None
            and _has_unpublished_changes(copy, post, public_slug),
            published_at=post.published_at.astimezone(UTC) if post and post.published_at else None,
            public_updated_at=post.updated_at.astimezone(UTC) if post else None,
            public_slug=public_slug,
            public_url=f"{self.public_site_url}/posts/{public_slug}/"
            if status == PostStatus.PUBLISHED
            else None,
            created_at=copy.created_at.astimezone(UTC),
            saved_at=copy.updated_at.astimezone(UTC),
        )

    def to_admin_post(
        self, copy: PostWorkingCopy, post: Post | None, public_slug: str | None
    ) -> AdminPost:
        return AdminPost(
            **self._summary(copy, post, public_slug).model_dump(),
            body_markdown=copy.body_markdown,
            reading_minutes=services.reading_minutes(copy.body_markdown),
        )

    async def list_posts(self, *, page: int, page_size: int) -> AdminPostPage:
        total = await repositories.count_working_copies(self.session)
        offset = (page - 1) * page_size
        # past the end there is nothing to fetch, and a huge page would overflow the database offset
        rows = (
            await repositories.list_working_copies(self.session, offset=offset, limit=page_size)
            if offset < total
            else []
        )
        return AdminPostPage(
            items=[self._summary(*row) for row in rows],
            page=page,
            page_size=page_size,
            total=total,
        )

    async def get(self, post_id: uuid.UUID) -> AdminPost:
        row = await repositories.find_working_copy(self.session, post_id)
        if row is None or row[0].deleted_at:
            raise NotFoundError("文章不存在", extra={"code": "not_found"})
        return self.to_admin_post(*row)

    async def create(self, data: CreateInput) -> tuple[AdminPost, bool]:
        """The post with this id, and whether this call is the one that created it."""
        # posts before working copies: a post published in between has its copy by then
        if await repositories.post_exists(
            self.session, data.id
        ) and not await repositories.find_working_copy(self.session, data.id):
            raise ConflictError("该编号已被使用", extra={"code": "id_in_use"})
        created = await repositories.insert_working_copy(
            self.session, data.id, data.model_dump(exclude={"id"})
        )
        await self.session.commit()
        row = await repositories.find_working_copy(self.session, data.id)
        assert row  # working copies are never removed
        if row[0].deleted_at:
            raise GoneError("草稿已删除", extra={"code": "post_deleted"})
        return self.to_admin_post(*row), created

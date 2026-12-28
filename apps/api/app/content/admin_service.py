"""What the author reads and writes: the working copy, seen next to what readers see."""

from __future__ import annotations

import re
import uuid
from datetime import UTC

from sqlalchemy.ext.asyncio import AsyncSession

from app.content import repositories, services
from app.content.admin_schemas import (
    AdminPost,
    AdminPostPage,
    AdminPostSummary,
    CreateInput,
    PostInput,
    SaveInput,
)
from app.content.models import Post, PostStatus, PostWorkingCopy
from app.core.errors import ConflictError, GoneError, NotFoundError, ValidationFailed
from app.core.problem import CurrentVersion, FieldError

# Control characters and lone surrogates: the database cannot hold NUL, and a surrogate cannot be
# encoded at all. A single line also has no break of any kind; the body keeps tabs and newlines.
_NOT_IN_A_LINE = re.compile(r"[\x00-\x1f\x7f-\x9f\u2028\u2029\ud800-\udfff]")
_NOT_IN_A_BODY = re.compile(r"[\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f\ud800-\udfff]")
# attribute, name in the API, most code points, what it must not contain
_LIMITS = (
    ("slug", "slug", 200, _NOT_IN_A_LINE),
    ("title", "title", 120, _NOT_IN_A_LINE),
    ("summary", "summary", 300, _NOT_IN_A_LINE),
    ("body_markdown", "bodyMarkdown", 100_000, _NOT_IN_A_BODY),
)


def check_fields(data: PostInput) -> None:
    """What every save must satisfy; half-written content passes."""
    errors: list[dict[str, str]] = []
    for attribute, field, limit, forbidden in _LIMITS:
        value: str = getattr(data, attribute)
        if len(value) > limit:
            error = FieldError(field=field, code="too_long", message=f"最多 {limit} 个字符")
        elif forbidden.search(value):
            error = FieldError(field=field, code="invalid_format", message="含有不允许的字符")
        else:
            continue
        errors.append(error.model_dump())
    if errors:
        raise ValidationFailed(errors)


def _status(post: Post | None) -> PostStatus:
    return PostStatus(post.status) if post else PostStatus.DRAFT


def check_version(copy: PostWorkingCopy, version: int, status: PostStatus) -> None:
    """Refuse a write made from anything but the current version."""
    if version == copy.version:
        return
    current = CurrentVersion(
        version=copy.version, saved_at=copy.updated_at.astimezone(UTC), status=status
    )
    raise ConflictError(
        "内容已在别处修改",
        extra={
            "code": "version_conflict",
            "current": current.model_dump(mode="json", by_alias=True),
        },
    )


def _not_found() -> NotFoundError:
    return NotFoundError("文章不存在", extra={"code": "not_found"})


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
        status = _status(post)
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
            raise _not_found()
        return self.to_admin_post(*row)

    async def create(self, data: CreateInput) -> tuple[AdminPost, bool]:
        """The post with this id, and whether this call is the one that created it."""
        check_fields(data)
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

    async def save(self, post_id: uuid.UUID, data: SaveInput) -> AdminPost:
        # gone comes first: a late save must not match the emptied content of a deleted draft
        if await repositories.lock_working_copy(self.session, post_id) is None:
            raise _not_found()
        check_fields(data)
        row = await repositories.find_working_copy(self.session, post_id)
        assert row  # locked above
        copy, post, public_slug = row
        content = data.model_dump(exclude={"version"})
        # the same content again succeeds, so a save whose response was lost can be resent
        if any(getattr(copy, name) != value for name, value in content.items()):
            check_version(copy, data.version, _status(post))
            for name, value in content.items():
                setattr(copy, name, value)
            copy.version += 1
            await self.session.flush()
            await self.session.refresh(copy)
        # built before the commit releases the lock, so it shows this write and no later one
        saved = self.to_admin_post(copy, post, public_slug)
        await self.session.commit()
        return saved

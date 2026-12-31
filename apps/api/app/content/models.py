from __future__ import annotations

import uuid
from datetime import datetime
from enum import StrEnum
from typing import Literal

from sqlalchemy import CheckConstraint, DateTime, ForeignKey, Index, Text
from sqlalchemy.dialects.postgresql import ARRAY
from sqlalchemy.orm import Mapped, mapped_column

from app.core.db.base import Base, TimestampMixin


class PostStatus(StrEnum):
    DRAFT = "draft"
    PUBLISHED = "published"
    UNPUBLISHED = "unpublished"


Language = Literal["zh", "en"]


class Post(TimestampMixin, Base):
    __tablename__ = "posts"
    __table_args__ = (
        CheckConstraint("status in ('draft', 'published', 'unpublished')", name="status"),
        CheckConstraint("title <> ''", name="title_not_empty"),
        CheckConstraint("summary <> ''", name="summary_not_empty"),
        CheckConstraint("status = 'draft' or published_at is not null", name="published_at_set"),
        CheckConstraint("language in ('zh', 'en')", name="language"),
    )

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    title: Mapped[str] = mapped_column(Text)
    summary: Mapped[str] = mapped_column(Text)
    body_markdown: Mapped[str] = mapped_column(Text)
    status: Mapped[str] = mapped_column(Text)
    published_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    tags: Mapped[list[str]] = mapped_column(ARRAY(Text), server_default="{}")
    tag_keys: Mapped[list[str]] = mapped_column(ARRAY(Text), server_default="{}")
    language: Mapped[str] = mapped_column(Text, server_default="zh")
    # The writer's account id; NULL is the site owner.
    user_id: Mapped[str | None] = mapped_column(Text, index=True)


class PostSlug(TimestampMixin, Base):
    __tablename__ = "post_slugs"
    __table_args__ = (CheckConstraint("slug ~ '^[a-z0-9-]{1,100}$'", name="slug_format"),)

    slug: Mapped[str] = mapped_column(Text, primary_key=True)
    post_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("posts.id"), index=True)
    is_current: Mapped[bool]


class PostWorkingCopy(TimestampMixin, Base):
    """What the author is editing; publishing copies it into ``posts`` under the same id."""

    __tablename__ = "post_working_copies"
    __table_args__ = (
        CheckConstraint("version >= 1", name="version_positive"),
        CheckConstraint("language in ('zh', 'en')", name="language"),
    )

    # No foreign key to posts: a draft has no posts row yet.
    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    slug: Mapped[str] = mapped_column(Text, server_default="")
    title: Mapped[str] = mapped_column(Text, server_default="")
    summary: Mapped[str] = mapped_column(Text, server_default="")
    body_markdown: Mapped[str] = mapped_column(Text, server_default="")
    tags: Mapped[list[str]] = mapped_column(ARRAY(Text), server_default="{}")
    language: Mapped[str] = mapped_column(Text, server_default="zh")
    version: Mapped[int] = mapped_column(server_default="1")
    deleted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    # The writer's account id; NULL is the site owner.
    user_id: Mapped[str | None] = mapped_column(Text, index=True)


# Column expressions rather than text(): SQL strings are reserved for repositories.
Index(
    "uq_post_slugs_current_post_id",
    PostSlug.post_id,
    unique=True,
    postgresql_where=PostSlug.is_current,
)
Index(
    "ix_posts_published_at_id",
    Post.published_at,
    Post.id,
    postgresql_where=Post.status == PostStatus.PUBLISHED.value,
)

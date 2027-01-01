from __future__ import annotations

import uuid
from datetime import datetime

from pydantic import ConfigDict

from app.content.models import Language, PostStatus
from app.content.review.schemas import OwnReview
from app.core.schemas import CamelModel


class PostInput(CamelModel):
    """What the author edits. Half-written posts are normal, so every part may be empty."""

    model_config = ConfigDict(extra="forbid")

    slug: str = ""
    title: str = ""
    summary: str = ""
    body_markdown: str = ""
    # left out by a page or a caller that knows no tags: a save then keeps the stored ones
    tags: list[str] | None = None
    # the same for the language: a new post then takes zh
    language: Language | None = None


class CreateInput(PostInput):
    id: uuid.UUID  # chosen by the client, so that a repeated request creates nothing new


class SaveInput(PostInput):
    """A save replaces the whole working copy; only tags and language may be left out."""

    version: int
    slug: str
    title: str
    summary: str
    body_markdown: str


class VersionInput(CamelModel):
    """An action on the stored working copy, naming the version it was decided on."""

    model_config = ConfigDict(extra="forbid")

    version: int


class AdminPostSummary(CamelModel):
    id: uuid.UUID
    status: PostStatus
    version: int
    slug: str
    title: str
    summary: str
    tags: list[str]
    language: Language
    has_unpublished_changes: bool
    published_at: datetime | None
    public_updated_at: datetime | None
    public_slug: str | None
    public_url: str | None
    created_at: datetime
    saved_at: datetime
    review: OwnReview | None  # None: neither waiting for the site owner nor sent back


class AdminPost(AdminPostSummary):
    body_markdown: str
    reading_minutes: int


class AdminPostPage(CamelModel):
    items: list[AdminPostSummary]
    page: int
    page_size: int
    total: int


class AdminTags(CamelModel):
    items: list[str]


class AdminMe(CamelModel):
    """What the writing page may know of its account; never the account id."""

    is_owner: bool
    # tells the browser's local backups of accounts apart; None for the site owner
    backup_scope: str | None


class AdminQuota(CamelModel):
    """The caller's own usage next to their limits; a limit of None is no limit."""

    is_owner: bool
    image_bytes: int  # deleted but restorable ones included
    image_bytes_limit: int
    uploads_today: int
    uploads_limit: int
    drafts: int
    drafts_limit: int | None
    pending_reviews: int
    pending_reviews_limit: int | None

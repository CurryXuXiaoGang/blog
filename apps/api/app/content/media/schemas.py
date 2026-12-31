from __future__ import annotations

import uuid
from datetime import datetime

from app.content.models import Language
from app.core.schemas import CamelModel


class MediaUsage(CamelModel):
    total_bytes: int
    total_limit_bytes: int
    today_count: int
    daily_limit: int


class AdminMedia(CamelModel):
    id: uuid.UUID
    url: str
    width: int
    height: int
    size_bytes: int
    usage: MediaUsage


class AdminMediaPost(CamelModel):
    """A post whose working copy or public version refers to the image."""

    id: uuid.UUID
    title: str
    published: bool  # readers see the image in it now
    language: Language  # that of the title


class AdminMediaItem(CamelModel):
    id: uuid.UUID
    url: str
    width: int
    height: int
    size_bytes: int
    created_at: datetime
    deleted_at: datetime | None
    alt: str
    alt_language: Language  # of the text that gave alt; zh when there is none
    posts: list[AdminMediaPost]


class AdminMediaPage(CamelModel):
    items: list[AdminMediaItem]
    page: int
    page_size: int
    total: int
    usage: MediaUsage

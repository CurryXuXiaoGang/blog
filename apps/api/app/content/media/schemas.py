from __future__ import annotations

import uuid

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

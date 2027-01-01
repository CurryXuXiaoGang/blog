from __future__ import annotations

import uuid
from datetime import datetime
from typing import Literal

from pydantic import ConfigDict

from app.core.schemas import CamelModel


class SiteOverview(CamelModel):
    pending_posts: int
    pending_profiles: int


class SitePost(CamelModel):
    """A post that has been public, as readers see or saw it. Never names its writer by account."""

    id: uuid.UUID
    title: str
    pen_name: str | None  # None: no profile, or the writer has left
    author: Literal["owner", "writer", "anonymous"]  # who may be asked for a reason, or restored
    status: Literal["published", "unpublished"]
    published_at: datetime  # the first publication
    public_url: str | None  # only while readers can open it


class SitePostPage(CamelModel):
    items: list[SitePost]
    page: int
    page_size: int
    total: int


class TakeDownInput(CamelModel):
    model_config = ConfigDict(extra="forbid")

    reason: str | None = None  # required for a writer's post

from __future__ import annotations

import uuid
from datetime import datetime
from typing import Literal

from pydantic import AwareDatetime, ConfigDict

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


class SiteWriter(CamelModel):
    """An account that has started writing, as its profile names it. Never by its account.

    One who was stopped and has left has only the time of the stop to be known by: everything
    else is None."""

    profile_id: uuid.UUID | None  # also None: listed by hand, with no profile
    name: str | None
    handle: str | None
    since: datetime | None  # None only for one who has left
    posts: int | None  # those readers can open
    stopped_at: datetime | None


class SiteWriterPage(CamelModel):
    items: list[SiteWriter]  # those listed first, then those who have left
    page: int
    page_size: int
    total: int  # both kinds: what the pages are of
    listed: int  # those still on the list
    limit: int  # how many may have started writing at once


class StopWriterInput(CamelModel):
    model_config = ConfigDict(extra="forbid")

    profile_id: uuid.UUID


class ResumeWriterInput(CamelModel):
    model_config = ConfigDict(extra="forbid")

    stopped_at: AwareDatetime


class Stopped(CamelModel):
    stopped_at: datetime

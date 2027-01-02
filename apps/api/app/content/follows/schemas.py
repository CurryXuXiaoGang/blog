from __future__ import annotations

from datetime import datetime

from pydantic import ConfigDict, Field, StrictBool

from app.content.schemas import PostListItem
from app.core.schemas import CamelModel


class FollowQuery(CamelModel):
    """The author is named in a body only: addresses end up in access logs."""

    model_config = ConfigDict(extra="forbid")

    handle: str


class FollowInput(FollowQuery):
    following: StrictBool


class FollowState(CamelModel):
    """Where the reader asking stands with one author."""

    following: bool
    # the author is the reader
    is_self: bool = Field(serialization_alias="self")


class FollowedAuthor(CamelModel):
    handle: str
    name: str
    followed_at: datetime
    # has a published post now, so that there is a page to link to
    published: bool


class FollowPage(CamelModel):
    items: list[FollowedAuthor]
    page: int
    page_size: int
    total: int


class FollowedPostPage(CamelModel):
    items: list[PostListItem]
    page: int
    page_size: int
    total: int
    # how many authors the reader follows
    followed: int

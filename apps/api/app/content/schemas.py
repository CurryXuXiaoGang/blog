from __future__ import annotations

from datetime import datetime
from typing import Literal

from pydantic import Field

from app.content.models import Language
from app.core.schemas import CamelModel

SortKey = Literal["latest", "likes", "views"]


class Byline(CamelModel):
    name: str
    handle: str | None
    # the writer left and kept the post: no page to link to
    departed: bool


class PostSummary(CamelModel):
    slug: str
    title: str
    summary: str
    cover_image_url: str | None
    url: str
    published_at: datetime
    updated_at: datetime
    reading_minutes: int
    language: Language
    author: Byline | None


class PostLink(CamelModel):
    slug: str
    title: str
    language: Language


class PostDetail(PostSummary):
    body_markdown: str
    previous: PostLink | None
    next: PostLink | None
    tags: list[str]
    # None when the feature that counts it is off, or it could not be read
    views: int | None
    likes: int | None
    # Not the site owner's: written by another account, whether or not its writer has since left.
    guest: bool = Field(default=False, exclude_if=lambda guest: not guest)
    # No author to give, and no one else is to be named: a guest's post, or profiles are on.
    unsigned: bool = Field(default=False, exclude_if=lambda unsigned: not unsigned)


class PostListItem(PostSummary):
    tags: list[str]
    # None when the feature that counts it is off
    views: int | None
    likes: int | None


class PostPage(CamelModel):
    items: list[PostListItem]
    page: int
    page_size: int
    total: int
    # what `sort` accepts right now, so the web offers nothing that would be a 404
    sorts: list[SortKey]
    # whether authors can be followed, so that the web offers no tab that would be a 404
    following: bool


class TagCount(CamelModel):
    name: str
    count: int


class TagList(CamelModel):
    items: list[TagCount]


class MonthCount(CamelModel):
    month: str
    count: int


class MonthList(CamelModel):
    items: list[MonthCount]

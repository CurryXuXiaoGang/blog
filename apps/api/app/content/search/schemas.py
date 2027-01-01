from __future__ import annotations

from datetime import datetime

from pydantic import Field

from app.content.models import Language
from app.content.schemas import Byline
from app.core.schemas import CamelModel


def _nobody(author: Byline | None) -> bool:
    """Leaves the field out altogether: without a byline the response has no `author`."""
    return author is None


class Segment(CamelModel):
    """A piece of text; `hit` marks what matched the search."""

    text: str
    hit: bool


class SearchHit(CamelModel):
    slug: str
    title: list[Segment]
    published_at: datetime
    snippet: list[Segment]
    language: Language
    author: Byline | None = Field(default=None, exclude_if=_nobody)


class SearchPage(CamelModel):
    items: list[SearchHit]
    total: int
    page: int
    page_size: int


class RelatedPost(CamelModel):
    slug: str
    title: str
    published_at: datetime
    language: Language
    author: Byline | None = Field(default=None, exclude_if=_nobody)


class RelatedPosts(CamelModel):
    items: list[RelatedPost]

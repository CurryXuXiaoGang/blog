from __future__ import annotations

from datetime import datetime

from app.content.models import Language
from app.core.schemas import CamelModel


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


class RelatedPosts(CamelModel):
    items: list[RelatedPost]

from __future__ import annotations

from datetime import datetime

from app.core.schemas import CamelModel


class ViewStats(CamelModel):
    views: int


class LikeCount(CamelModel):
    likes: int


class ReactionState(CamelModel):
    """What the reader asking has done with a post."""

    liked: bool
    favorited: bool


class Favorite(CamelModel):
    slug: str
    title: str
    favorited_at: datetime


class FavoritePage(CamelModel):
    items: list[Favorite]
    page: int
    page_size: int
    total: int

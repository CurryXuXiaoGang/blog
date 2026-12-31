from __future__ import annotations

from datetime import datetime

from app.content.models import Language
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
    language: Language
    favorited_at: datetime


class FavoritePage(CamelModel):
    items: list[Favorite]
    page: int
    page_size: int
    total: int


class _ExportedReaction(CamelModel):
    """Slug and title are null while the post is not published: only the record is the reader's."""

    slug: str | None
    title: str | None


class ExportedLike(_ExportedReaction):
    liked_at: datetime


class ExportedFavorite(_ExportedReaction):
    favorited_at: datetime


class ReaderExport(CamelModel):
    """Everything the blog keeps about the reader asking."""

    nickname: str | None
    likes: list[ExportedLike]
    favorites: list[ExportedFavorite]
    # always empty until readers can comment and report
    comments: list[object]
    reports: list[object]
    blocked: bool

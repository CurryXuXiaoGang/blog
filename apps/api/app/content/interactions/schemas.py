from __future__ import annotations

import re
from datetime import datetime
from typing import Annotated, Literal

from pydantic import AwareDatetime, BaseModel, BeforeValidator, ConfigDict, Field, StrictBool

from app.content.models import Language
from app.core.schemas import CamelModel


class ViewStats(CamelModel):
    views: int


class LikeCount(CamelModel):
    likes: int


class ReactionRequest(BaseModel):
    """What the reader wants to be so; in a body, because addresses are logged."""

    model_config = ConfigDict(extra="forbid")

    # any text: one that no post has is not found, however it is written
    slug: str
    kind: Literal["like", "favorite"]
    on: StrictBool


def _written_out(value: object) -> object:
    """Pydantic would take a number, and a text of digits, for seconds since 1970."""
    if isinstance(value, str) and re.match(r"[0-9]{4}-[0-9]{2}-[0-9]{2}T", value):
        return value
    raise ValueError("a date and time with a time zone is required")


class OfflineReactionCancel(BaseModel):
    """The kind and time of one record, as the list of them gave it."""

    # not a `CamelModel`, which would take `reacted_at` too
    model_config = ConfigDict(extra="forbid")

    kind: Literal["like", "favorite"]
    reacted_at: Annotated[AwareDatetime, BeforeValidator(_written_out)] = Field(alias="reactedAt")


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


class OfflineReaction(CamelModel):
    """A like or favorite on a post that is not published, and nothing that tells which post.

    Not the id either: the feed publishes it beside the title. Its kind and time name it.
    """

    kind: Literal["like", "favorite"]
    reacted_at: datetime


class OfflineReactionPage(CamelModel):
    items: list[OfflineReaction]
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


class ExportedFollow(CamelModel):
    name: str
    handle: str
    followed_at: datetime


class ReaderExport(CamelModel):
    """Everything the blog keeps about the reader asking."""

    nickname: str | None
    likes: list[ExportedLike]
    favorites: list[ExportedFavorite]
    follows: list[ExportedFollow]
    # always empty until readers can comment and report
    comments: list[object]
    reports: list[object]
    blocked: bool

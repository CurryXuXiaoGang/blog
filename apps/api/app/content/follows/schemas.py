from __future__ import annotations

from pydantic import ConfigDict, Field

from app.core.schemas import CamelModel


class FollowQuery(CamelModel):
    """The author is named in a body only: addresses end up in access logs."""

    model_config = ConfigDict(extra="forbid")

    handle: str


class FollowInput(FollowQuery):
    following: bool


class FollowState(CamelModel):
    """Where the reader asking stands with one author."""

    following: bool
    # the author is the reader
    is_self: bool = Field(serialization_alias="self")

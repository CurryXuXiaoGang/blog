from __future__ import annotations

from pydantic import ConfigDict

from app.core.schemas import CamelModel


class PublicAuthor(CamelModel):
    handle: str
    name: str
    bio: str
    post_count: int


class PublicAuthorDetail(PublicAuthor):
    # whether a reader can follow them now
    followable: bool


class AuthorList(CamelModel):
    items: list[PublicAuthor]


class OwnProfile(CamelModel):
    """What a writer sees of their own profile; the handle is read only."""

    handle: str
    name: str
    bio: str


class ProfileInput(CamelModel):
    model_config = ConfigDict(extra="forbid")

    name: str
    bio: str

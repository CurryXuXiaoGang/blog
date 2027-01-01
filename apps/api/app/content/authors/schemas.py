from __future__ import annotations

from pydantic import ConfigDict

from app.core.schemas import CamelModel


class PublicAuthor(CamelModel):
    handle: str
    name: str
    bio: str
    post_count: int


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


class OpenWriting(CamelModel):
    """What anybody is told while open writing is on."""

    guidelines_version: str


class StartInput(CamelModel):
    """What is in the fields is judged by the service, which names the field that is wrong."""

    model_config = ConfigDict(extra="forbid")

    name: str
    handle: str
    bio: str
    # of the guidelines the page showed
    guidelines_version: str
    agreed: bool

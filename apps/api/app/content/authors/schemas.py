from __future__ import annotations

from typing import Literal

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
    # null while view counting is switched off, or when the total could not be read
    views: int | None


class AuthorList(CamelModel):
    items: list[PublicAuthor]


class Proposal(CamelModel):
    """A pen name and bio the site owner has not approved, waiting or returned with why."""

    name: str
    bio: str
    state: Literal["pending", "returned"]
    reason: str | None


class OwnProfile(CamelModel):
    """What a writer sees of their own profile; the handle is read only. `name` and `bio` are
    what readers see."""

    handle: str
    name: str
    bio: str
    proposal: Proposal | None
    is_public: bool  # whether the writer's page opens
    awaits_first_post: bool  # whether no post of theirs was ever public


class ProfileText(CamelModel):
    """A pen name and bio."""

    name: str
    bio: str


class ReviewedProfile(CamelModel):
    """The profile that approving the writer's post makes public, as the site owner reads it."""

    handle: str
    name: str
    bio: str
    current: ProfileText | None  # what readers see now, if they see any and it is something else
    seen: str  # sent back with the approval: which profile was read
    changed: bool
    first: bool  # no post of the writer's was ever public
    mixed_scripts: bool
    uncommon_letters: bool  # the name has letters few names here are written in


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

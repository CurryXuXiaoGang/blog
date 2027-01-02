from __future__ import annotations

import uuid
from datetime import datetime
from typing import Literal

from pydantic import ConfigDict

from app.content.authors.schemas import ProfileText, ReviewedProfile
from app.content.models import Language
from app.core.schemas import CamelModel

ReviewState = Literal["pending", "returned"]
ChangedField = Literal["title", "summary", "slug", "tags", "language", "bodyMarkdown"]


class OwnReview(CamelModel):
    """Where the writer's own post stands with the site owner."""

    state: ReviewState
    submitted_at: datetime
    reason: str | None  # the owner's, only once returned


class PendingReview(CamelModel):
    """A submission in the site owner's list. Names its writer as readers would see them, and
    never by account."""

    submission_id: uuid.UUID
    title: str
    pen_name: str | None  # None: the writer has no profile
    submitted_at: datetime
    is_update: bool  # the post has been public before


class PendingReviewPage(CamelModel):
    items: list[PendingReview]
    page: int
    page_size: int
    total: int


class ReviewImage(CamelModel):
    id: uuid.UUID
    path: str  # where the site owner reads it while the submission waits


class ReviewDetail(PendingReview):
    """The submission as it would be published."""

    summary: str
    slug: str
    tags: list[str]
    language: Language
    body_markdown: str
    reading_minutes: int
    images: list[ReviewImage]  # in the order the text first mentions them
    public_url: str | None  # of the post as readers see it now
    profile: ReviewedProfile | None  # None: the writer has no profile
    # what differs from what is, or before a takedown was, public; empty for a new post
    changed: list[ChangedField]


class ApproveInput(CamelModel):
    model_config = ConfigDict(extra="forbid")

    profile_seen: str  # `profile.seen` of the detail the site owner read


class ReturnInput(CamelModel):
    model_config = ConfigDict(extra="forbid")

    reason: str


class Approved(CamelModel):
    public_url: str


class PendingProfile(CamelModel):
    """A writer's new pen name or bio in the site owner's list, beside what readers see. Names
    the profile by its own id, never by account."""

    profile_id: uuid.UUID
    handle: str
    current: ProfileText
    proposed: ProfileText
    seen: str  # sent back with the decision: which proposal was read
    proposed_at: datetime
    mixed_scripts: bool
    uncommon_letters: bool


class PendingProfilePage(CamelModel):
    items: list[PendingProfile]
    page: int
    page_size: int
    total: int


class ProfileApproveInput(CamelModel):
    """Which proposal is decided on; in the body, as addresses are logged (design D23)."""

    model_config = ConfigDict(extra="forbid")

    profile_id: uuid.UUID
    seen: str


class ProfileReturnInput(ProfileApproveInput):
    reason: str

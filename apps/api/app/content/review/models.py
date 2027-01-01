from __future__ import annotations

import uuid
from datetime import datetime

from sqlalchemy import CheckConstraint, DateTime, ForeignKey, Text
from sqlalchemy.orm import Mapped, mapped_column

from app.core.db.base import Base


class PostReview(Base):
    """A writer's post that waits for the site owner, or that the owner sent back."""

    # No created_at/updated_at: neither is needed, and updated_at would record when the owner
    # returned the post (design D13).
    __tablename__ = "post_reviews"
    __table_args__ = (
        CheckConstraint("state in ('pending', 'returned')", name="state"),
        CheckConstraint("(reason is not null) = (state = 'returned')", name="reason_when_returned"),
        # the site owner's posts are never reviewed, so there is always a writer
        CheckConstraint("user_id <> ''", name="user_id_not_empty"),
    )

    post_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("post_working_copies.id"), primary_key=True
    )
    user_id: Mapped[str] = mapped_column(Text, index=True)
    # New on every submission: the owner decides on what was read, not on a later submission.
    submission_id: Mapped[uuid.UUID] = mapped_column(unique=True)
    state: Mapped[str] = mapped_column(Text)
    # The working copy's version at submission.
    version: Mapped[int]
    submitted_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    reason: Mapped[str | None] = mapped_column(Text)

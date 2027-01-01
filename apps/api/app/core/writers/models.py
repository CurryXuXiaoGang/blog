from __future__ import annotations

from datetime import datetime

from sqlalchemy import CheckConstraint, DateTime, Text
from sqlalchemy.orm import Mapped, mapped_column

from app.core.db.base import Base, TimestampMixin


class AuthorAccount(TimestampMixin, Base):
    """An account that has started writing. The site owner is configured, not listed here."""

    __tablename__ = "authors"

    # The curryxu.com account id; there is no users table to reference.
    user_id: Mapped[str] = mapped_column(Text, primary_key=True)
    # which author guidelines were agreed to, at `created_at`; null for a row made before that
    guidelines_version: Mapped[str | None] = mapped_column(Text)


class WritingStop(Base):
    """An account the site owner has stopped from writing. It outlives the row in `authors`."""

    __tablename__ = "writing_stops"
    __table_args__ = (CheckConstraint("user_id <> ''", name="user_id_not_empty"),)

    user_id: Mapped[str] = mapped_column(Text, primary_key=True)
    # whole seconds and unique: the writer quotes it in a letter and the owner resumes by it
    stopped_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), unique=True)

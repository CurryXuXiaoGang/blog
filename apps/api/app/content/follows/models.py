from __future__ import annotations

import uuid

from sqlalchemy import ForeignKey, Text
from sqlalchemy.orm import Mapped, mapped_column

from app.core.db.base import Base, TimestampMixin


class AuthorFollow(TimestampMixin, Base):
    """One reader following one author; only ever shown to that reader. ``user_id`` is the
    account at curryxu.com."""

    __tablename__ = "author_follows"

    user_id: Mapped[str] = mapped_column(Text, primary_key=True, index=True)
    # the profile and not the author's account id: the owner has none, and a writer who leaves
    # takes the follows along with the profile (add-author-follows D1)
    author_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("author_profiles.id", ondelete="CASCADE"), primary_key=True, index=True
    )

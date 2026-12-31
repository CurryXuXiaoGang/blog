from __future__ import annotations

from sqlalchemy import Text
from sqlalchemy.orm import Mapped, mapped_column

from app.core.db.base import Base, TimestampMixin


class AuthorAccount(TimestampMixin, Base):
    """An invited writer. The site owner is configured, not listed here."""

    __tablename__ = "authors"

    # The curryxu.com account id; there is no users table to reference.
    user_id: Mapped[str] = mapped_column(Text, primary_key=True)

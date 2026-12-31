from __future__ import annotations

import uuid

from sqlalchemy import BigInteger, ForeignKey
from sqlalchemy.orm import Mapped, mapped_column

from app.core.db.base import Base, TimestampMixin


class PostViewCount(TimestampMixin, Base):
    """One total per post and nothing about who read it. Apart from ``posts``, whose
    ``updated_at`` a count must not move (design D5)."""

    __tablename__ = "post_view_counts"

    post_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("posts.id"), primary_key=True)
    views: Mapped[int] = mapped_column(BigInteger)

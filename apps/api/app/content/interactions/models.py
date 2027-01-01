from __future__ import annotations

import uuid
from datetime import date

from sqlalchemy import BigInteger, ForeignKey, Text
from sqlalchemy.orm import Mapped, mapped_column

from app.core.db.base import Base, TimestampMixin


class PostViewCount(TimestampMixin, Base):
    """One total per post and nothing about who read it. Apart from ``posts``, whose
    ``updated_at`` a count must not move (design D5)."""

    __tablename__ = "post_view_counts"

    post_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("posts.id"), primary_key=True)
    views: Mapped[int] = mapped_column(BigInteger)


class SiteViewDay(Base):
    """The whole site's total on one Asia/Shanghai day; neither a reader nor a post. No
    timestamps: they would tell when the day's first and last views were (design D6)."""

    __tablename__ = "site_view_days"

    day: Mapped[date] = mapped_column(primary_key=True)
    views: Mapped[int] = mapped_column(BigInteger)


class _Reaction(TimestampMixin):
    """One reader's mark on one post; ``user_id`` is the account at curryxu.com."""

    post_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("posts.id"), primary_key=True)
    user_id: Mapped[str] = mapped_column(Text, primary_key=True, index=True)


class PostLike(_Reaction, Base):
    __tablename__ = "post_likes"


class PostFavorite(_Reaction, Base):
    """Only ever shown to the reader whose it is."""

    __tablename__ = "post_favorites"

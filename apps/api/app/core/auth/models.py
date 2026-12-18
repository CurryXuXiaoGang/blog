from __future__ import annotations

from datetime import datetime

from sqlalchemy import DateTime, Integer, Text
from sqlalchemy.orm import Mapped, mapped_column

from app.core.db.base import Base, TimestampMixin


class AuthRateLimit(Base, TimestampMixin):
    """Per-source fixed-window rate-limit counter.

    Primary key is (source_key, window_start).  ``source_key`` is an HMAC of
    the client address so the raw IP is never stored.
    """

    __tablename__ = "auth_rate_limits"

    source_key: Mapped[str] = mapped_column(Text, primary_key=True)
    window_start: Mapped[datetime] = mapped_column(DateTime(timezone=True), primary_key=True)
    count: Mapped[int] = mapped_column(Integer, nullable=False, default=0)

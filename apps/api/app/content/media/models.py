from __future__ import annotations

import uuid
from datetime import datetime

from sqlalchemy import DateTime, Text
from sqlalchemy.orm import Mapped, mapped_column

from app.core.db.base import Base, TimestampMixin


class Media(TimestampMixin, Base):
    """One uploaded image; the bytes are in object storage under its id."""

    __tablename__ = "media"

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True)
    ext: Mapped[str] = mapped_column(Text)
    width: Mapped[int]
    height: Mapped[int]
    size_bytes: Mapped[int]
    deleted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    # The writer's account id; NULL is the site owner.
    user_id: Mapped[str | None] = mapped_column(Text, index=True)
    # When the stored object was moved to the trash area, for images of an author who left.
    object_removed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))

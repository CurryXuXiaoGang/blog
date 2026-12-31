from __future__ import annotations

import uuid
from datetime import datetime

from sqlalchemy import DateTime, Text, false
from sqlalchemy.orm import Mapped, mapped_column

from app.core.db.base import Base, TimestampMixin


class Reader(TimestampMixin, Base):
    """An account that has written something here. Made by a write, never by a read (D33)."""

    __tablename__ = "readers"

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    # the account at curryxu.com; there is no users table here to refer to
    user_id: Mapped[str] = mapped_column(Text, unique=True)
    nickname: Mapped[str | None] = mapped_column(Text)
    nickname_rev: Mapped[int] = mapped_column(server_default="0")
    # whether a comment of theirs has ever passed review; the policy keeps no time for it
    trusted: Mapped[bool] = mapped_column(server_default=false())
    blocked_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class DeletedAccount(TimestampMixin, Base):
    """Refuses the tokens a deleted account still holds: its id and times, nothing else (D37)."""

    __tablename__ = "deleted_accounts"

    user_id: Mapped[str] = mapped_column(Text, primary_key=True)

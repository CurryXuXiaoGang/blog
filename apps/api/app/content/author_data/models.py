from __future__ import annotations

from sqlalchemy import Text
from sqlalchemy.orm import Mapped, mapped_column

from app.core.db.base import Base, TimestampMixin


class RetiredHandle(TimestampMixin, Base):
    """The page address of an author who left, kept so that no one else gets it.

    It holds no account id and account deletion leaves it.
    """

    __tablename__ = "retired_handles"

    handle: Mapped[str] = mapped_column(Text, primary_key=True)

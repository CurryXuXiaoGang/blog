from __future__ import annotations

from uuid import UUID, uuid4

from sqlalchemy import Boolean, Index, Text, Uuid, text
from sqlalchemy.orm import Mapped, mapped_column

from app.core.db.base import Base, TimestampMixin


class LegalDocument(Base, TimestampMixin):
    """A versioned legal document (terms of service or privacy policy).

    At most one row per ``type`` has ``is_active = TRUE``, enforced by a
    partial unique index so deactivated history rows are preserved.
    """

    __tablename__ = "legal_documents"

    id: Mapped[UUID] = mapped_column(Uuid, primary_key=True, default=uuid4)
    type: Mapped[str] = mapped_column(Text, nullable=False)
    version: Mapped[str] = mapped_column(Text, nullable=False)
    html_content: Mapped[str] = mapped_column(Text, nullable=False)
    is_active: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)

    __table_args__ = (
        Index(
            "ix_legal_documents_type_active",
            "type",
            unique=True,
            postgresql_where=text("is_active IS TRUE"),
        ),
    )

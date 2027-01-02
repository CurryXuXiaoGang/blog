from __future__ import annotations

import uuid
from datetime import datetime

from sqlalchemy import CheckConstraint, DateTime, Index, Text, UniqueConstraint, func
from sqlalchemy.orm import Mapped, mapped_column

from app.core.db.base import Base, TimestampMixin


class AuthorProfile(TimestampMixin, Base):
    """What readers see of a writer; the account id never leaves the server."""

    __tablename__ = "author_profiles"
    __table_args__ = (
        UniqueConstraint("handle"),
        UniqueConstraint("user_id", postgresql_nulls_not_distinct=True),
        CheckConstraint("handle ~ '^[a-z0-9-]{2,30}$'", name="handle_format"),
        # nothing proposed, waiting for the site owner, or returned with the reason
        CheckConstraint(
            "(proposed_name IS NULL AND proposed_bio IS NULL AND proposed_at IS NULL"
            " AND proposal_reason IS NULL)"
            " OR (proposed_name IS NOT NULL AND proposed_bio IS NOT NULL"
            " AND (proposed_at IS NULL) <> (proposal_reason IS NULL))",
            name="proposal_shape",
        ),
    )

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    # The writer's account id; NULL is the site owner.
    user_id: Mapped[str | None] = mapped_column(Text)
    handle: Mapped[str] = mapped_column(Text)
    name: Mapped[str] = mapped_column(Text)
    bio: Mapped[str] = mapped_column(Text, server_default="")
    # A name and bio the site owner has not approved; `name` and `bio` stay what readers see.
    # Deferred, so that no public query reads them.
    proposed_name: Mapped[str | None] = mapped_column(
        Text, deferred=True, deferred_group="proposal"
    )
    proposed_bio: Mapped[str | None] = mapped_column(Text, deferred=True, deferred_group="proposal")
    proposed_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), deferred=True, deferred_group="proposal"
    )
    proposal_reason: Mapped[str | None] = mapped_column(
        Text, deferred=True, deferred_group="proposal"
    )
    # Unused and to be dropped (add-author-data-rights D11): no longer read or moved by an update.
    # The column stays while a running release still selects it.
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), deferred=True
    )


# a column expression rather than text(): SQL strings are reserved for repositories
Index("uq_author_profiles_lower_name", func.lower(AuthorProfile.name), unique=True)
# one waiting name per writer, whatever its case; a returned one is free again
Index(
    "uq_author_profiles_lower_proposed_name",
    func.lower(AuthorProfile.proposed_name),
    unique=True,
    postgresql_where=AuthorProfile.proposed_at.is_not(None),
)

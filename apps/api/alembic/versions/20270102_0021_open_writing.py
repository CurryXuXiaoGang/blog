"""who may write once writing is open: the guidelines agreed to, and stopped writers

Revision ID: 0021
Revises: 0020
Create Date: 2027-01-02

"""

from __future__ import annotations

import sqlalchemy as sa

from alembic import op

revision = "0021"
down_revision = "0020"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("authors", sa.Column("guidelines_version", sa.Text(), nullable=True))
    op.create_table(
        "writing_stops",
        sa.Column("user_id", sa.Text(), nullable=False),
        sa.Column("stopped_at", sa.DateTime(timezone=True), nullable=False),
        sa.CheckConstraint("user_id <> ''", name=op.f("ck_writing_stops_user_id_not_empty")),
        sa.PrimaryKeyConstraint("user_id", name=op.f("pk_writing_stops")),
        sa.UniqueConstraint("stopped_at", name=op.f("uq_writing_stops_stopped_at")),
    )


def downgrade() -> None:
    op.drop_table("writing_stops")
    op.drop_column("authors", "guidelines_version")

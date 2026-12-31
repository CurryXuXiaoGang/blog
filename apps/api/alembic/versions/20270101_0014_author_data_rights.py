"""retired page addresses, and when an image left storage

Revision ID: 0014
Revises: 0013
Create Date: 2027-01-01

"""

from __future__ import annotations

import sqlalchemy as sa

from alembic import op

revision = "0014"
down_revision = "0013"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "retired_handles",
        sa.Column("handle", sa.Text(), nullable=False),
        *[
            sa.Column(
                name, sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False
            )
            for name in ("created_at", "updated_at")
        ],
        sa.PrimaryKeyConstraint("handle", name=op.f("pk_retired_handles")),
    )
    op.add_column("media", sa.Column("object_removed_at", sa.DateTime(timezone=True)))


def downgrade() -> None:
    op.drop_column("media", "object_removed_at")
    op.drop_table("retired_handles")

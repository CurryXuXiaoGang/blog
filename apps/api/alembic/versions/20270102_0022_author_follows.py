"""authors a reader follows

Revision ID: 0022
Revises: 0019
Create Date: 2027-01-02

"""

from __future__ import annotations

import sqlalchemy as sa

from alembic import op

revision = "0022"
# 0020 and 0021 belong to changes still in review; renumbered onto them before merging
down_revision = "0019"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "author_follows",
        sa.Column("user_id", sa.Text(), nullable=False),
        sa.Column("author_id", sa.Uuid(), nullable=False),
        *[
            sa.Column(
                name, sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False
            )
            for name in ("created_at", "updated_at")
        ],
        sa.ForeignKeyConstraint(
            ["author_id"],
            ["author_profiles.id"],
            name=op.f("fk_author_follows_author_id_author_profiles"),
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("user_id", "author_id", name=op.f("pk_author_follows")),
    )
    op.create_index("ix_author_follows_user_id", "author_follows", ["user_id"])
    op.create_index("ix_author_follows_author_id", "author_follows", ["author_id"])


def downgrade() -> None:
    op.drop_table("author_follows")

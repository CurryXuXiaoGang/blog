"""post and image ownership, writer list

Revision ID: 0012
Revises: 0011
Create Date: 2026-12-31

"""

from __future__ import annotations

import sqlalchemy as sa

from alembic import op

revision = "0012"
down_revision = "0011"
branch_labels = None
depends_on = None

_TABLES = ("posts", "post_working_copies", "media")


def upgrade() -> None:
    # Nullable with no default: NULL means the site owner, so existing rows and the rows a rolled
    # back application writes need no backfill.
    for table in _TABLES:
        op.add_column(table, sa.Column("user_id", sa.Text(), nullable=True))
        op.create_index(op.f(f"ix_{table}_user_id"), table, ["user_id"])
    op.create_table(
        "authors",
        sa.Column("user_id", sa.Text(), nullable=False),
        *[
            sa.Column(
                name, sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False
            )
            for name in ("created_at", "updated_at")
        ],
        sa.PrimaryKeyConstraint("user_id", name=op.f("pk_authors")),
    )


def downgrade() -> None:
    op.drop_table("authors")
    for table in _TABLES:
        op.drop_index(op.f(f"ix_{table}_user_id"), table_name=table)
        op.drop_column(table, "user_id")

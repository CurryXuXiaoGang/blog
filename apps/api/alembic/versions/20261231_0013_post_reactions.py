"""post likes and favorites

Revision ID: 0013
Revises: 0012
Create Date: 2026-12-31

"""

from __future__ import annotations

import sqlalchemy as sa

from alembic import op

revision = "0013"
down_revision = "0012"
branch_labels = None
depends_on = None

_TABLES = ("post_likes", "post_favorites")


def upgrade() -> None:
    for table in _TABLES:
        op.create_table(
            table,
            sa.Column("post_id", sa.Uuid(), nullable=False),
            sa.Column("user_id", sa.Text(), nullable=False),
            *(
                sa.Column(
                    name,
                    sa.DateTime(timezone=True),
                    server_default=sa.func.now(),
                    nullable=False,
                )
                for name in ("created_at", "updated_at")
            ),
            # the primary key begins with the foreign key's column, and so is its index
            sa.ForeignKeyConstraint(["post_id"], ["posts.id"], name=f"fk_{table}_post_id_posts"),
            sa.PrimaryKeyConstraint("post_id", "user_id", name=f"pk_{table}"),
        )
        op.create_index(f"ix_{table}_user_id", table, ["user_id"])


def downgrade() -> None:
    for table in reversed(_TABLES):
        op.drop_index(f"ix_{table}_user_id", table_name=table)
        op.drop_table(table)

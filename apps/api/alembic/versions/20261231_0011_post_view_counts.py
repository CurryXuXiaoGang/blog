"""post view counts

Revision ID: 0011
Revises: 0009
Create Date: 2026-12-31

"""

from __future__ import annotations

import sqlalchemy as sa

from alembic import op

# 0010 belongs to a change on another branch; whichever merges second moves its down_revision
revision = "0011"
down_revision = "0009"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "post_view_counts",
        sa.Column("post_id", sa.Uuid(), nullable=False),
        sa.Column("views", sa.BigInteger(), nullable=False),
        sa.Column(
            "created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False
        ),
        sa.Column(
            "updated_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False
        ),
        # the primary key is also the index of the foreign key
        sa.ForeignKeyConstraint(
            ["post_id"], ["posts.id"], name="fk_post_view_counts_post_id_posts"
        ),
        sa.PrimaryKeyConstraint("post_id", name="pk_post_view_counts"),
    )


def downgrade() -> None:
    op.drop_table("post_view_counts")

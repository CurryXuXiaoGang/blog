"""posts waiting for the site owner's review

Revision ID: 0017
Revises: 0016
Create Date: 2027-01-01

"""

from __future__ import annotations

import sqlalchemy as sa

from alembic import op

revision = "0017"
down_revision = "0016"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "post_reviews",
        sa.Column("post_id", sa.Uuid(), nullable=False),
        sa.Column("user_id", sa.Text(), nullable=False),
        sa.Column("submission_id", sa.Uuid(), nullable=False),
        sa.Column("state", sa.Text(), nullable=False),
        sa.Column("version", sa.Integer(), nullable=False),
        sa.Column("submitted_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("reason", sa.Text(), nullable=True),
        sa.CheckConstraint("state in ('pending', 'returned')", name=op.f("ck_post_reviews_state")),
        sa.CheckConstraint(
            "(reason is not null) = (state = 'returned')",
            name=op.f("ck_post_reviews_reason_when_returned"),
        ),
        sa.CheckConstraint("user_id <> ''", name=op.f("ck_post_reviews_user_id_not_empty")),
        sa.ForeignKeyConstraint(
            ["post_id"],
            ["post_working_copies.id"],
            name=op.f("fk_post_reviews_post_id_post_working_copies"),
        ),
        sa.PrimaryKeyConstraint("post_id", name=op.f("pk_post_reviews")),
        sa.UniqueConstraint("submission_id", name=op.f("uq_post_reviews_submission_id")),
    )
    op.create_index("ix_post_reviews_user_id", "post_reviews", ["user_id"])


def downgrade() -> None:
    op.drop_table("post_reviews")

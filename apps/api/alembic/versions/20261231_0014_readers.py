"""readers and deleted accounts

Revision ID: 0014
Revises: 0013
Create Date: 2026-12-31

"""

from __future__ import annotations

import sqlalchemy as sa

from alembic import op

revision = "0014"
down_revision = "0013"
branch_labels = None
depends_on = None


def _timestamps() -> list[sa.Column[object]]:
    return [
        sa.Column(name, sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False)
        for name in ("created_at", "updated_at")
    ]


def upgrade() -> None:
    op.create_table(
        "readers",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("user_id", sa.Text(), nullable=False),
        sa.Column("nickname", sa.Text(), nullable=True),
        sa.Column("nickname_rev", sa.Integer(), server_default="0", nullable=False),
        sa.Column("trusted", sa.Boolean(), server_default=sa.false(), nullable=False),
        sa.Column("blocked_at", sa.DateTime(timezone=True), nullable=True),
        *_timestamps(),
        sa.PrimaryKeyConstraint("id", name="pk_readers"),
        # also the index that arch.md asks for on user_id
        sa.UniqueConstraint("user_id", name="uq_readers_user_id"),
    )
    op.create_table(
        "deleted_accounts",
        sa.Column("user_id", sa.Text(), nullable=False),
        *_timestamps(),
        sa.PrimaryKeyConstraint("user_id", name="pk_deleted_accounts"),
    )


def downgrade() -> None:
    op.drop_table("deleted_accounts")
    op.drop_table("readers")

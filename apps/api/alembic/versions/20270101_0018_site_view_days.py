"""the site's total of views on each day

Revision ID: 0018
Revises: 0016
Create Date: 2027-01-01

"""

from __future__ import annotations

import sqlalchemy as sa

from alembic import op

# 0017 is left to another branch, whose migration has to be renumbered (design D4)
revision = "0018"
down_revision = "0016"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "site_view_days",
        sa.Column("day", sa.Date(), nullable=False),
        sa.Column("views", sa.BigInteger(), nullable=False),
        *[
            sa.Column(
                name, sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False
            )
            for name in ("created_at", "updated_at")
        ],
        sa.PrimaryKeyConstraint("day", name=op.f("pk_site_view_days")),
    )


def downgrade() -> None:
    op.drop_table("site_view_days")

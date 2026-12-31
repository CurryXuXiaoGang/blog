"""post tags

Revision ID: 0009
Revises: 0008
Create Date: 2026-12-30

"""

from __future__ import annotations

import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

from alembic import op

revision = "0009"
down_revision = "0008"
branch_labels = None
depends_on = None

_COLUMNS = (("posts", "tags"), ("posts", "tag_keys"), ("post_working_copies", "tags"))


def upgrade() -> None:
    # The server default lets a rolled back application keep inserting without naming the columns.
    for table, column in _COLUMNS:
        op.add_column(
            table,
            sa.Column(column, postgresql.ARRAY(sa.Text()), server_default="{}", nullable=False),
        )


def downgrade() -> None:
    for table, column in _COLUMNS:
        op.drop_column(table, column)

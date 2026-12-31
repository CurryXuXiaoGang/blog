"""post language

Revision ID: 0010
Revises: 0009
Create Date: 2026-12-31

"""

from __future__ import annotations

import sqlalchemy as sa

from alembic import op

revision = "0010"
down_revision = "0009"
branch_labels = None
depends_on = None

_TABLES = ("posts", "post_working_copies")


def upgrade() -> None:
    # The server default marks existing rows Chinese and keeps a rolled back application inserting.
    for table in _TABLES:
        op.add_column(table, sa.Column("language", sa.Text(), server_default="zh", nullable=False))
        # The naming convention expands this to ck_<table>_language.
        op.create_check_constraint("language", table, "language in ('zh', 'en')")


def downgrade() -> None:
    # Dropping the column drops its check constraint with it.
    for table in _TABLES:
        op.drop_column(table, "language")

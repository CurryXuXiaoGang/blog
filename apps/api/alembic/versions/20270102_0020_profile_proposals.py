"""a pen name and bio waiting for the site owner's approval

Revision ID: 0020
Revises: 0019
Create Date: 2027-01-02

"""

from __future__ import annotations

import sqlalchemy as sa

from alembic import op

revision = "0020"
down_revision = "0019"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("author_profiles", sa.Column("proposed_name", sa.Text(), nullable=True))
    op.add_column("author_profiles", sa.Column("proposed_bio", sa.Text(), nullable=True))
    op.add_column(
        "author_profiles", sa.Column("proposed_at", sa.DateTime(timezone=True), nullable=True)
    )
    op.add_column("author_profiles", sa.Column("proposal_reason", sa.Text(), nullable=True))
    op.create_check_constraint(
        op.f("ck_author_profiles_proposal_shape"),
        "author_profiles",
        "(proposed_name IS NULL AND proposed_bio IS NULL AND proposed_at IS NULL"
        " AND proposal_reason IS NULL)"
        " OR (proposed_name IS NOT NULL AND proposed_bio IS NOT NULL"
        " AND (proposed_at IS NULL) <> (proposal_reason IS NULL))",
    )
    op.create_index(
        "uq_author_profiles_lower_proposed_name",
        "author_profiles",
        [sa.literal_column("lower(proposed_name)")],
        unique=True,
        postgresql_where=sa.column("proposed_at").is_not(None),
    )


def downgrade() -> None:
    op.drop_index("uq_author_profiles_lower_proposed_name", table_name="author_profiles")
    op.drop_constraint(op.f("ck_author_profiles_proposal_shape"), "author_profiles", type_="check")
    for column in ("proposal_reason", "proposed_at", "proposed_bio", "proposed_name"):
        op.drop_column("author_profiles", column)

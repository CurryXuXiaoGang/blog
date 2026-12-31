"""author profiles, with the site owner's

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


def upgrade() -> None:
    op.create_table(
        "author_profiles",
        sa.Column("id", sa.Uuid(), nullable=False),
        # NULL is the site owner, as for posts
        sa.Column("user_id", sa.Text(), nullable=True),
        sa.Column("handle", sa.Text(), nullable=False),
        sa.Column("name", sa.Text(), nullable=False),
        sa.Column("bio", sa.Text(), server_default="", nullable=False),
        *[
            sa.Column(
                name, sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False
            )
            for name in ("created_at", "updated_at")
        ],
        sa.CheckConstraint(
            "handle ~ '^[a-z0-9-]{2,30}$'", name=op.f("ck_author_profiles_handle_format")
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_author_profiles")),
        sa.UniqueConstraint("handle", name=op.f("uq_author_profiles_handle")),
        # also the index on user_id; one profile for the owner as for everyone else
        sa.UniqueConstraint(
            "user_id", name=op.f("uq_author_profiles_user_id"), postgresql_nulls_not_distinct=True
        ),
    )
    op.create_index(
        "uq_author_profiles_lower_name", "author_profiles", [sa.text("lower(name)")], unique=True
    )
    op.execute(
        "INSERT INTO author_profiles (id, handle, name) "
        "VALUES (gen_random_uuid(), 'curry', 'curry')"
    )


def downgrade() -> None:
    op.drop_table("author_profiles")

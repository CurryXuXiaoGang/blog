"""post working copies

Revision ID: 0007
Revises: 0006
Create Date: 2026-12-28

"""

from __future__ import annotations

import sqlalchemy as sa

from alembic import op

revision = "0007"
down_revision = "0006"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "post_working_copies",
        sa.Column("id", sa.Uuid(), nullable=False),
        *[
            sa.Column(name, sa.Text(), server_default="", nullable=False)
            for name in ("slug", "title", "summary", "body_markdown")
        ],
        sa.Column("version", sa.Integer(), server_default="1", nullable=False),
        sa.Column("deleted_at", sa.DateTime(timezone=True), nullable=True),
        *[
            sa.Column(
                name, sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False
            )
            for name in ("created_at", "updated_at")
        ],
        sa.CheckConstraint("version >= 1", name=op.f("ck_post_working_copies_version_positive")),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_post_working_copies")),
    )
    # Every existing post gets a working copy equal to what is public now.
    op.execute(
        """
        INSERT INTO post_working_copies
            (id, slug, title, summary, body_markdown, created_at, updated_at)
        SELECT posts.id, coalesce(post_slugs.slug, ''), posts.title, posts.summary,
               posts.body_markdown, posts.created_at, posts.updated_at
        FROM posts
        LEFT JOIN post_slugs ON post_slugs.post_id = posts.id AND post_slugs.is_current
        """
    )


def downgrade() -> None:
    op.drop_table("post_working_copies")

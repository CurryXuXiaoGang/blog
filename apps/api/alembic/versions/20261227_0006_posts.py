"""posts and post slugs

Revision ID: 0006
Revises: 0005
Create Date: 2026-12-27

"""

from __future__ import annotations

import sqlalchemy as sa

from alembic import op

revision = "0006"
down_revision = "0005"
branch_labels = None
depends_on = None


def _timestamps() -> list[sa.Column[object]]:
    return [
        sa.Column(name, sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False)
        for name in ("created_at", "updated_at")
    ]


def upgrade() -> None:
    op.create_table(
        "posts",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("title", sa.Text(), nullable=False),
        sa.Column("summary", sa.Text(), nullable=False),
        sa.Column("body_markdown", sa.Text(), nullable=False),
        sa.Column("status", sa.Text(), nullable=False),
        sa.Column("published_at", sa.DateTime(timezone=True), nullable=True),
        *_timestamps(),
        sa.CheckConstraint(
            "status in ('draft', 'published', 'unpublished')", name=op.f("ck_posts_status")
        ),
        sa.CheckConstraint("title <> ''", name=op.f("ck_posts_title_not_empty")),
        sa.CheckConstraint("summary <> ''", name=op.f("ck_posts_summary_not_empty")),
        sa.CheckConstraint(
            "status = 'draft' or published_at is not null",
            name=op.f("ck_posts_published_at_set"),
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_posts")),
    )
    op.create_index(
        "ix_posts_published_at_id",
        "posts",
        ["published_at", "id"],
        postgresql_where=sa.text("status = 'published'"),
    )
    op.create_table(
        "post_slugs",
        sa.Column("slug", sa.Text(), nullable=False),
        sa.Column("post_id", sa.Uuid(), nullable=False),
        sa.Column("is_current", sa.Boolean(), nullable=False),
        *_timestamps(),
        sa.CheckConstraint("slug ~ '^[a-z0-9-]{1,100}$'", name=op.f("ck_post_slugs_slug_format")),
        sa.ForeignKeyConstraint(
            ["post_id"], ["posts.id"], name=op.f("fk_post_slugs_post_id_posts")
        ),
        sa.PrimaryKeyConstraint("slug", name=op.f("pk_post_slugs")),
    )
    op.create_index(op.f("ix_post_slugs_post_id"), "post_slugs", ["post_id"])
    op.create_index(
        "uq_post_slugs_current_post_id",
        "post_slugs",
        ["post_id"],
        unique=True,
        postgresql_where=sa.text("is_current"),
    )

    # restrict_violation is an integrity error, so drivers report it like any other constraint.
    op.execute(
        """
        CREATE FUNCTION posts_keep_published_at() RETURNS trigger LANGUAGE plpgsql AS $$
        BEGIN
            IF OLD.published_at IS NOT NULL
               AND NEW.published_at IS DISTINCT FROM OLD.published_at THEN
                RAISE EXCEPTION 'posts.published_at cannot be changed once set'
                    USING ERRCODE = 'restrict_violation';
            END IF;
            RETURN NEW;
        END
        $$
        """
    )
    op.execute(
        """
        CREATE TRIGGER posts_keep_published_at BEFORE UPDATE ON posts
        FOR EACH ROW EXECUTE FUNCTION posts_keep_published_at()
        """
    )
    op.execute(
        """
        CREATE FUNCTION post_slugs_keep_used() RETURNS trigger LANGUAGE plpgsql AS $$
        BEGIN
            IF TG_OP = 'DELETE'
               OR NEW.slug IS DISTINCT FROM OLD.slug
               OR NEW.post_id IS DISTINCT FROM OLD.post_id THEN
                RAISE EXCEPTION 'a used slug cannot be deleted, renamed or reassigned'
                    USING ERRCODE = 'restrict_violation';
            END IF;
            RETURN NEW;
        END
        $$
        """
    )
    op.execute(
        """
        CREATE TRIGGER post_slugs_keep_used BEFORE UPDATE OR DELETE ON post_slugs
        FOR EACH ROW EXECUTE FUNCTION post_slugs_keep_used()
        """
    )


def downgrade() -> None:
    # Dropping the tables drops their indexes and triggers; the functions outlive them.
    op.drop_table("post_slugs")
    op.drop_table("posts")
    op.execute("DROP FUNCTION post_slugs_keep_used()")
    op.execute("DROP FUNCTION posts_keep_published_at()")

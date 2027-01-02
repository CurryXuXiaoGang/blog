"""Accounts' content and the owner's, seeded and read back row by row."""

from __future__ import annotations

import uuid
from collections.abc import Collection
from datetime import UTC, datetime, timedelta
from typing import Any

from sqlalchemy import Table, select, text
from sqlalchemy.ext.asyncio import AsyncSession

from app.content.author_data import repositories
from app.content.authors.models import AuthorProfile
from app.content.interactions.models import PostViewCount
from app.content.media.models import Media
from app.content.models import PostWorkingCopy
from app.content.review.models import PostReview
from app.core.db.base import Base
from tests.integration.admin_client import WRITER, WRITER_B, add_writer
from tests.integration.posts_factory import make_post, make_profile

AT = datetime(2026, 12, 1, tzinfo=UTC)
PEN_NAME = "林一笔名"
BIO = "林一的简介"
OWNED = {"posts", "post_working_copies", "media", "author_profiles", "authors", "post_reviews"}
# the site owner is never listed, and never reviewed
SITE_OWNED = OWNED - {"authors", "post_reviews"}
# a reader's, removed by `erase_deleted_account` and not by anything an author does
READER_OWNED = {"readers", "deleted_accounts", "post_likes", "post_favorites", "author_follows"}
# set by the site owner, not content: leaving keeps it, and only the account's deletion removes it
STOP_OWNED = {"writing_stops"}

Rows = dict[str, list[dict[str, Any]]]


async def stored_rows(session: AsyncSession) -> Rows:
    """Every row of every table, every column, as stored now."""
    found = {}
    for table in Base.metadata.sorted_tables:
        result = await session.execute(select(table).order_by(*table.primary_key.columns))
        found[table.name] = [dict(row) for row in result.mappings()]
    await session.rollback()
    return found


async def _time_columns(session: AsyncSession) -> dict[str, list[str]]:
    """Every column of the database that holds a point in time, by table; from its catalog, so
    that one no model names is read too."""
    result = await session.execute(
        text(
            "SELECT table_name, column_name FROM information_schema.columns "
            "WHERE table_schema = 'public' AND data_type LIKE 'timestamp %'"
        )
    )
    found: dict[str, list[str]] = {}
    for table, column in result:
        found.setdefault(table, []).append(column)
    assert found
    return found


async def stored_times(session: AsyncSession) -> list[tuple[str, str, datetime]]:
    """Table, column and value of every time stored now; one without a zone is read as UTC."""
    found = []
    for table, columns in (await _time_columns(session)).items():
        for column in columns:
            # names from the system catalog
            query = f'SELECT "{column}" FROM "{table}" WHERE "{column}" IS NOT NULL'  # noqa: S608
            for value in (await session.execute(text(query))).scalars():
                aware = value if value.tzinfo else value.replace(tzinfo=UTC)
                found.append((table, column, aware))
    await session.rollback()
    return found


async def age_times(session: AsyncSession, age: timedelta) -> None:
    """Moves every stored time `age` into the past, as if all of it was written then."""
    columns_by_table = await _time_columns(session)
    # for this transaction: a trigger keeps a publication time from being changed
    await session.execute(text("SET LOCAL session_replication_role = replica"))
    for table, columns in columns_by_table.items():
        values = ", ".join(f'"{column}" = "{column}" - :age' for column in columns)
        # names from the system catalog
        await session.execute(text(f'UPDATE "{table}" SET {values}'), {"age": age})  # noqa: S608
    await session.commit()


async def tables_with_an_owner(session: AsyncSession) -> set[str]:
    """Every table of the database with a `user_id` column; from its catalog, as above."""
    result = await session.execute(
        text(
            "SELECT table_name FROM information_schema.columns "
            "WHERE table_schema = 'public' AND column_name = 'user_id'"
        )
    )
    found = set(result.scalars())
    await session.rollback()
    return found


async def rows_mentioning(session: AsyncSession, needles: Collection[str]) -> dict[str, int]:
    """How many rows of each table contain one of `needles` anywhere, the whole row read as text;
    tables with none are left out. The tables are those of the database's catalog, so that one no
    model names is searched too."""
    # r::text escapes these, and an empty needle is in every row
    assert needles and all(needle and not set(needle) & set('"\\') for needle in needles)
    tables = await session.scalars(
        text(
            "SELECT tablename FROM pg_tables "
            "WHERE schemaname = 'public' AND tablename <> 'alembic_version'"
        )
    )
    condition = " OR ".join(f"strpos(r::text, :n{i}) > 0" for i in range(len(needles)))
    values = {f"n{i}": needle for i, needle in enumerate(needles)}
    found = {}
    for table in tables.all():
        # names from the system catalog, the needles bound
        query = f'SELECT count(*) FROM "{table}" AS r WHERE {condition}'  # noqa: S608
        if count := (await session.execute(text(query), values)).scalar_one():
            found[table] = count
    await session.rollback()
    return found


def owned_tables() -> list[Table]:
    tables = [table for table in Base.metadata.sorted_tables if "user_id" in table.c]
    # so that finding nothing cannot pass, and a new table is looked at when it arrives
    assert {table.name for table in tables} == OWNED | READER_OWNED | STOP_OWNED
    return [table for table in tables if table.name in OWNED]


def take_deletion_markers(rows: Rows) -> list[str]:
    """Takes the markers of deleted accounts out of `rows`: the one place an id of such an account
    stays (reader-data), so that the rest can be compared or searched."""
    return [row["user_id"] for row in rows.pop("deleted_accounts")]


def rows_of(rows: Rows, user_id: str | None) -> Rows:
    return {
        table.name: [row for row in rows[table.name] if row["user_id"] == user_id]
        for table in owned_tables()
    }


def view_counts_of(rows: Rows, posts: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """The view counts of these posts; the table has no owner of its own."""
    ids = {post["id"] for post in posts}
    return [row for row in rows["post_view_counts"] if row["post_id"] in ids]


def working_copy(owner: str | None, **values: Any) -> PostWorkingCopy:
    return PostWorkingCopy(
        user_id=owner,
        slug="kept-address",
        title="标题",
        summary="摘要",
        body_markdown="正文",
        tags=["标签"],
        language="en",
        version=2,
        **values,
    )


async def add_reviews(
    session: AsyncSession, writer: str, *, body: str = "正文", reason: str = "请注明出处"
) -> None:
    """Two more drafts of the writer's, one waiting for the site owner and one sent back."""
    for state, why in (("pending", None), ("returned", reason)):
        copy = working_copy(writer)
        copy.body_markdown = body
        session.add(copy)
        await session.flush()
        session.add(
            PostReview(
                post_id=copy.id,
                user_id=writer,
                submission_id=uuid.uuid4(),
                state=state,
                version=copy.version,
                submitted_at=AT,
                reason=why,
            )
        )
    await session.commit()


def image_row(owner: str | None, **values: Any) -> Media:
    return Media(
        id=uuid.uuid4(), ext="png", width=4, height=3, size_bytes=10, user_id=owner, **values
    )


async def seed_others(session: AsyncSession) -> None:
    """The owner and a second writer, with something in every table that has an owner."""
    for owner, handle in ((None, "curry"), (WRITER_B, "yi")):
        await make_profile(session, handle, handle, user_id=owner, bio="简介")
        for slug, status in ((f"{handle}-live", "published"), (f"{handle}-off", "unpublished")):
            post = await make_post(
                session,
                slug,
                status=status,
                published_at=AT,
                body="正文",
                tags=["标签"],
                language="en",
                user_id=owner,
            )
            session.add(PostViewCount(post_id=post.id, views=7))
        session.add_all(
            [
                working_copy(owner),
                working_copy(owner, deleted_at=AT),
                image_row(owner),
                image_row(owner, deleted_at=AT),
            ]
        )
    await session.commit()
    await add_writer(session, WRITER_B)
    await add_reviews(session, WRITER_B)


async def seed_writer(session: AsyncSession) -> None:
    await make_profile(session, "linyi", PEN_NAME, user_id=WRITER, bio=BIO)
    await add_writer(session, WRITER)


async def assert_address_free(session: AsyncSession, handle: str) -> None:
    """Nothing holds the page address, and another writer can be given it at once."""
    assert (await stored_rows(session))["retired_handles"] == []
    assert await repositories.is_handle_retired(session, handle) is False
    session.add(AuthorProfile(user_id=WRITER_B, handle=handle, name="别人", bio=""))
    await session.commit()

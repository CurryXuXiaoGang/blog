from __future__ import annotations

import asyncio
import uuid
from datetime import UTC, datetime
from typing import Any

import pytest
from sqlalchemy import text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession, create_async_engine
from sqlalchemy.pool import NullPool

from app.content import models
from tests.integration.test_migrations import _create_db, _drop_db, _make_urls


async def test_文章内容与状态__工作稿可以只有部分字段(db_session: AsyncSession) -> None:
    post_id = uuid.uuid4()
    draft = models.PostWorkingCopy(id=post_id)
    db_session.add(draft)
    await db_session.commit()
    await db_session.refresh(draft)

    assert (draft.id, draft.slug, draft.title, draft.summary, draft.body_markdown) == (
        post_id,
        "",
        "",
        "",
        "",
    )
    assert draft.version == 1
    assert draft.deleted_at is None
    assert draft.created_at is not None
    assert draft.updated_at is not None


async def test_文章内容与状态__工作稿版本号不能小于1(db_session: AsyncSession) -> None:
    db_session.add(models.PostWorkingCopy(id=uuid.uuid4(), version=0))
    with pytest.raises(IntegrityError, match="ck_post_working_copies_version_positive"):
        await db_session.commit()
    await db_session.rollback()


def test_新建与读取文章__迁移回填已有文章(postgres_url: str) -> None:
    """Upgrading from 0006 gives every existing post a working copy with the same content."""
    from alembic.config import Config

    from alembic import command

    dbname = "working_copy_backfill"
    temp_url, admin_url = _make_urls(postgres_url, dbname)
    with_slug, without_slug = uuid.uuid4(), uuid.uuid4()
    created = datetime(2026, 1, 1, 8, 0, tzinfo=UTC)
    saved = datetime(2026, 2, 1, 8, 0, tzinfo=UTC)

    async def _run(statement: str, params: dict[str, Any] | None = None) -> list[tuple[Any, ...]]:
        # NullPool: a failing statement must not leave a connection that blocks the drop.
        engine = create_async_engine(temp_url, poolclass=NullPool)
        async with engine.begin() as conn:
            result = await conn.execute(text(statement), params or {})
            return [tuple(row) for row in result] if result.returns_rows else []

    _create_db(admin_url, dbname)
    try:
        cfg = Config("alembic.ini")
        cfg.set_main_option("sqlalchemy.url", temp_url)
        command.upgrade(cfg, "0006")

        for post_id, title, status in (
            (with_slug, "有地址", "published"),
            (without_slug, "没地址", "unpublished"),
        ):
            asyncio.run(
                _run(
                    "INSERT INTO posts (id, title, summary, body_markdown, status,"
                    " published_at, created_at, updated_at) VALUES (:id, :title, '摘要',"
                    " E'  正文\\n', :status, :created, :created, :saved)",
                    {
                        "id": post_id,
                        "title": title,
                        "status": status,
                        "created": created,
                        "saved": saved,
                    },
                )
            )
        for slug, is_current in (("old-name", False), ("new-name", True)):
            asyncio.run(
                _run(
                    "INSERT INTO post_slugs (slug, post_id, is_current)"
                    " VALUES (:slug, :id, :is_current)",
                    {"slug": slug, "id": with_slug, "is_current": is_current},
                )
            )

        command.upgrade(cfg, "head")

        rows = asyncio.run(
            _run(
                "SELECT id, slug, title, summary, body_markdown, version, deleted_at,"
                " created_at, updated_at FROM post_working_copies"
            )
        )
        assert sorted(rows, key=lambda row: str(row[2])) == sorted(
            [
                (with_slug, "new-name", "有地址", "摘要", "  正文\n", 1, None, created, saved),
                (without_slug, "", "没地址", "摘要", "  正文\n", 1, None, created, saved),
            ],
            key=lambda row: str(row[2]),
        )
    finally:
        _drop_db(admin_url, dbname)

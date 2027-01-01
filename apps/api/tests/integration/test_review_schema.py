from __future__ import annotations

import uuid
from typing import Any

import pytest
from sqlalchemy import text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

_INSERT = text(
    "INSERT INTO post_reviews"
    " (post_id, user_id, submission_id, state, version, submitted_at, reason)"
    " VALUES (:post_id, :user_id, :submission_id, :state, :version, now(), :reason)"
)


async def _draft(session: AsyncSession) -> uuid.UUID:
    post_id = uuid.uuid4()
    await session.execute(
        text("INSERT INTO post_working_copies (id) VALUES (:id)"), {"id": post_id}
    )
    return post_id


def _row(post_id: uuid.UUID, /, **changes: Any) -> dict[str, Any]:
    row = {
        "post_id": post_id,
        "user_id": "w1",
        "submission_id": uuid.uuid4(),
        "state": "pending",
        "version": 1,
        "reason": None,
    }
    return row | changes


async def test_提交审核__记录表恰有七列且按作者建索引(db_session: AsyncSession) -> None:
    columns = await db_session.execute(
        text(
            "SELECT column_name, data_type, is_nullable FROM information_schema.columns"
            " WHERE table_schema = 'public' AND table_name = 'post_reviews'"
        )
    )
    assert {tuple(row) for row in columns} == {
        ("post_id", "uuid", "NO"),
        ("user_id", "text", "NO"),
        ("submission_id", "uuid", "NO"),
        ("state", "text", "NO"),
        ("version", "integer", "NO"),
        ("submitted_at", "timestamp with time zone", "NO"),
        ("reason", "text", "YES"),
    }
    indexes = await db_session.execute(
        text("SELECT indexname FROM pg_indexes WHERE tablename = 'post_reviews'")
    )
    assert "ix_post_reviews_user_id" in set(indexes.scalars())


async def test_提交审核__等待审核与带原因的退回可写入(db_session: AsyncSession) -> None:
    for changes in ({}, {"state": "returned", "reason": "改一下标题"}):
        await db_session.execute(_INSERT, _row(await _draft(db_session), **changes))
    await db_session.commit()


@pytest.mark.parametrize(
    ("changes", "violation"),
    [
        ({"reason": "改一下标题"}, "ck_post_reviews_reason_when_returned"),
        ({"state": "returned"}, "ck_post_reviews_reason_when_returned"),
        ({"state": "approved"}, "ck_post_reviews_state"),
        ({"user_id": None}, 'null value in column "user_id"'),
        ({"user_id": ""}, "ck_post_reviews_user_id_not_empty"),
        ({"post_id": uuid.uuid4()}, "fk_post_reviews_post_id_post_working_copies"),
    ],
)
async def test_提交审核__不合约束的记录写不进(
    db_session: AsyncSession, changes: dict[str, Any], violation: str
) -> None:
    row = _row(await _draft(db_session), **changes)
    with pytest.raises(IntegrityError, match=violation):
        await db_session.execute(_INSERT, row)
    await db_session.rollback()


@pytest.mark.parametrize(
    ("column", "violation"),
    [("post_id", "pk_post_reviews"), ("submission_id", "uq_post_reviews_submission_id")],
)
async def test_提交审核__一篇一条记录且提交编号不重复(
    db_session: AsyncSession, column: str, violation: str
) -> None:
    first = _row(await _draft(db_session))
    await db_session.execute(_INSERT, first)
    second = _row(await _draft(db_session), **{column: first[column]})
    with pytest.raises(IntegrityError, match=violation):
        await db_session.execute(_INSERT, second)
    await db_session.rollback()

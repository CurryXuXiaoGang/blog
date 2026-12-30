from __future__ import annotations

import uuid
from datetime import UTC, datetime
from typing import Any
from unittest.mock import AsyncMock

import pytest
from sqlalchemy.ext.asyncio import AsyncSession

from app.content import repositories
from app.content.search.index import SearchIndex
from app.content.search.text import plain_text

_T = datetime(2026, 1, 1, tzinfo=UTC)


async def test_搜索与推荐只含已发布内容__建缓存失败后下次请求恢复(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    old, new = uuid.uuid4(), uuid.uuid4()
    versions: list[tuple[uuid.UUID, datetime, datetime, str]] = [(old, _T, _T, "old")]
    bodies = {old: "地球", new: "火星"}
    broken = False
    read: list[str] = []

    async def list_versions(_: AsyncSession) -> Any:
        return list(versions)

    async def list_contents(_: AsyncSession, ids: list[uuid.UUID]) -> Any:
        return [(post_id, "标题", "摘要", bodies[post_id]) for post_id in ids]

    def sometimes_broken(markdown: str) -> str:
        read.append(markdown)
        if broken:
            raise RuntimeError("boom")
        return plain_text(markdown)

    monkeypatch.setattr(repositories, "list_published_versions", list_versions)
    monkeypatch.setattr(repositories, "list_contents", list_contents)
    monkeypatch.setattr("app.content.search.index.plain_text", sometimes_broken)
    session = AsyncMock(spec=AsyncSession)
    index = SearchIndex()
    assert [post.body for post in await index.snapshot(session)] == ["地球"]

    versions.insert(0, (new, _T, _T, "new"))
    broken = True
    for _ in range(2):  # the second one also shows that the lock was let go
        with pytest.raises(RuntimeError, match="boom"):
            await index.snapshot(session)

    broken = False
    assert [post.body for post in await index.snapshot(session)] == ["火星", "地球"]
    # what was already built is kept through the failure
    assert read == ["地球", "火星", "火星", "火星"]

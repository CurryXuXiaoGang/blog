"""The first request after a start reads every post, which may take longer than the site waits."""

from __future__ import annotations

import time
from datetime import UTC, datetime, timedelta

import httpx
import pytest
from sqlalchemy.ext.asyncio import AsyncSession

from app.content.search.budget import CpuBudget
from app.content.search.plain import plain_text
from tests.integration.admin_client import build_app
from tests.integration.posts_factory import make_post
from tests.service_logs import served

_T = datetime(2026, 1, 1, 8, 0, tzinfo=UTC)


@pytest.mark.parametrize("path", ["/api/v1/search?q=地球", "/api/v1/posts/p0/related"])
async def test_搜索与推荐只含已发布内容__读者先离开时已在算的留下(
    path: str, postgres_url: str, db_session: AsyncSession, monkeypatch: pytest.MonkeyPatch
) -> None:
    for n in range(4):
        await make_post(db_session, f"p{n}", published_at=_T + timedelta(days=n), body=f"地球 {n}")
    read: list[str] = []

    def slow(markdown: str, budget: CpuBudget) -> str:
        read.append(markdown)
        time.sleep(0.3)
        return plain_text(markdown, budget)

    monkeypatch.setattr("app.content.search.index.plain_text", slow)

    async with served(build_app(postgres_url)) as client:
        with pytest.raises(httpx.ReadTimeout):
            await client.get(path, timeout=0.4)
        assert 0 < len(read) < 4  # it left in the middle
        # one that comes while the rest is still being read waits for it
        response = await client.get(path)
        assert response.status_code == 200
        assert len(response.json()["items"]) == (4 if "search" in path else 3)
        started = time.monotonic()
        assert (await client.get(path)).status_code == 200
        assert time.monotonic() - started < 0.3

    assert sorted(read) == [f"地球 {n}" for n in range(4)]  # each once

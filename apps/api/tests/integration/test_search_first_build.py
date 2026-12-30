"""The first request after a start reads every post, which may take longer than the site waits."""

from __future__ import annotations

import asyncio
import threading
from datetime import UTC, datetime, timedelta

import pytest
from sqlalchemy.ext.asyncio import AsyncSession

from app.content.search.budget import CpuBudget
from app.content.search.plain import plain_text
from tests.integration.admin_client import build_app
from tests.integration.posts_factory import make_post
from tests.service_logs import leave_once, served

_T = datetime(2026, 1, 1, 8, 0, tzinfo=UTC)


@pytest.mark.parametrize("path", ["/api/v1/search?q=地球", "/api/v1/posts/p0/related"])
async def test_搜索与推荐只含已发布内容__读者先离开时已在算的留下(
    path: str, postgres_url: str, db_session: AsyncSession, monkeypatch: pytest.MonkeyPatch
) -> None:
    for n in range(4):
        # one title for all, which makes them alike enough to be related
        await make_post(
            db_session,
            f"p{n}",
            published_at=_T + timedelta(days=n),
            title="地球的自转",
            body=f"地球 {n}",
        )
    read: list[str] = []
    started, released = threading.Event(), threading.Event()

    def held(markdown: str, budget: CpuBudget) -> str:
        read.append(markdown)
        started.set()
        assert released.wait(20)
        return plain_text(markdown, budget)

    monkeypatch.setattr("app.content.search.index.plain_text", held)

    async with served(build_app(postgres_url)) as client:
        try:
            await leave_once(client, path, started)
            # answered after the reader left, so the service has seen that; nothing else is held up
            assert (await client.get("/healthz")).status_code == 200
            assert len(read) == 1  # it left in the middle
            # one that comes while the rest is still being read waits for it
            second = asyncio.create_task(client.get(path))
        finally:
            released.set()
        response = await second
        assert response.status_code == 200
        assert len(response.json()["items"]) == (4 if "search" in path else 3)
        assert (await client.get(path)).status_code == 200

    assert sorted(read) == [f"地球 {n}" for n in range(4)]  # each once

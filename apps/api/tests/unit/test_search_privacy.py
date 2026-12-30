"""A fault inside search is logged without what the reader typed."""

from __future__ import annotations

import uuid
from collections import Counter
from datetime import UTC, datetime
from urllib.parse import quote

import pytest

from app.content.search import service
from app.content.search.index import IndexedPost
from app.core.config import Settings
from app.main import create_app
from tests.service_logs import served, traces_of

_WORD = "绝密词甲"
_POST = IndexedPost(
    id=uuid.uuid4(),
    slug="a",
    published_at=datetime(2026, 1, 1, tzinfo=UTC),
    title=_WORD,
    summary="",
    body="",
    features=Counter(),
)


class _FixedIndex:
    async def snapshot(self, _: object) -> list[IndexedPost]:
        return [_POST]


@pytest.mark.parametrize("step", ["term_patterns", "matches", "mark", "snippet"])
async def test_搜索词不进服务日志__搜索内部出错(
    step: str,
    monkeypatch: pytest.MonkeyPatch,
    capsys: pytest.CaptureFixture[str],
    caplog: pytest.LogCaptureFixture,
) -> None:
    def broken(*_: object) -> None:
        try:
            raise ValueError(_WORD)
        except ValueError as cause:
            error = RuntimeError(f"cannot search {_WORD} {quote(_WORD)}")
            error.add_note(_WORD)
            raise error from cause

    monkeypatch.setattr(service, step, broken)
    app = create_app(Settings(app_env="local", database_url="postgresql+psycopg://x:x@x/x"))
    app.state.search_index = _FixedIndex()

    async with served(app) as client:
        response = await client.get("/api/v1/search", params={"q": _WORD})

    assert response.status_code == 500
    captured = capsys.readouterr()
    logged = captured.out + captured.err + caplog.text
    # the fault is still reported: what kind it was, and where
    assert "unhandled error" in logged
    assert "RuntimeError" in logged
    assert "in broken" in logged
    assert '"GET /api/v1/search HTTP/1.1" 500' in caplog.text
    assert traces_of(_WORD, logged) == []
    assert traces_of(_WORD, response.text) == []

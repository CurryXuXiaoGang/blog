"""What the reader typed stays out of the logs and the database when the database is involved.

The other cases are in tests/unit/test_search_privacy.py.
"""

from __future__ import annotations

import asyncio
import logging
import time
from collections.abc import Callable, Iterator
from datetime import UTC, datetime
from urllib.parse import quote

import httpx
import pytest
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession, create_async_engine

from app.content.search import service
from app.content.search.text import term_patterns
from tests.integration.admin_client import build_app
from tests.integration.posts_factory import make_post
from tests.service_logs import served, traces_of

_URL = "/api/v1/search"
_WORD = "绝密词丙"
_T = datetime(2026, 1, 1, 8, 0, tzinfo=UTC)
_UPPER = quote(_WORD)
_LOWER = _UPPER.lower()


@pytest.fixture(autouse=True)
def _restore_log_level() -> Iterator[None]:
    level = logging.getLogger().level
    yield
    logging.getLogger().setLevel(level)


def _with_option(url: str, option: str) -> str:
    """Connections of this address only are opened with a server setting."""
    return f"{url}?options={quote(f'-c {option}')}"


def _log_once_it_has(word: str, read: Callable[[], str]) -> str:
    deadline = time.monotonic() + 10
    while word not in (log := read()):
        assert time.monotonic() < deadline, "the control never reached the server's log"
        time.sleep(0.1)
    return log


async def test_搜索词不进服务日志__数据库收到的内容(
    postgres_url: str, postgres_log: Callable[[], str], db_session: AsyncSession
) -> None:
    # this session is not logged, so the word is in the server's log only if a search sends it
    await make_post(db_session, "a", published_at=_T, title=_WORD, body="缓存")
    url = _with_option(postgres_url, "log_statement=all")

    async with served(build_app(url)) as client:
        targets = {
            f"{_URL}?q={_UPPER}": 200,
            f"{_URL}?q={_LOWER}": 200,
            f"{_URL}?q={_UPPER}%20none": 200,
            f"{_URL}?q={_UPPER * 13}": 400,
            f"{_URL}?q={_UPPER}&page=abc": 400,
            f"{_URL}/?q={_UPPER}": 404,
        }
        for target, status in targets.items():
            assert (await client.get(target)).status_code == status, target
        for _ in range(58):
            last = await client.get(f"{_URL}?q={_UPPER}")
        assert last.status_code == 429

    # sent the same way afterwards: once it is in the log, so is everything before it
    engine = create_async_engine(url)
    async with engine.connect() as connection:
        await connection.execute(text("SELECT CAST(:word AS text)"), {"word": "对照词丁"})
    await engine.dispose()
    log = await asyncio.to_thread(_log_once_it_has, "对照词丁", postgres_log)

    assert "FROM posts JOIN post_slugs" in log
    assert traces_of(_WORD, log) == []


async def test_搜索词不进服务日志__数据库太慢直到超时(
    postgres_url: str,
    db_session: AsyncSession,
    capsys: pytest.CaptureFixture[str],
    caplog: pytest.LogCaptureFixture,
) -> None:
    app = build_app(_with_option(postgres_url, "statement_timeout=300"), log_level="DEBUG")
    await db_session.execute(text("LOCK TABLE posts IN ACCESS EXCLUSIVE MODE"))

    async with served(app) as client:
        for query in (_UPPER, _LOWER):
            assert (await client.get(f"{_URL}?q={query}")).status_code == 500
    await db_session.rollback()

    captured = capsys.readouterr()
    logged = captured.out + captured.err + caplog.text
    assert "QueryCanceled" in logged
    assert f'"GET {_URL} HTTP/1.1" 500' in logged
    assert traces_of(_WORD, logged) == []


@pytest.mark.parametrize("fails", [False, True], ids=["照常搜完", "数据库超时"])
async def test_搜索词不进服务日志__数据库太慢读者先离开(
    fails: bool,
    postgres_url: str,
    db_session: AsyncSession,
    monkeypatch: pytest.MonkeyPatch,
    capsys: pytest.CaptureFixture[str],
    caplog: pytest.LogCaptureFixture,
) -> None:
    await make_post(db_session, "a", published_at=_T, title=_WORD)
    searched: list[str] = []

    def watched(query: str) -> object:
        searched.append(query)
        return term_patterns(query)

    monkeypatch.setattr(service, "term_patterns", watched)
    timeout = 1500 if fails else 0  # 0 is no limit
    app = build_app(_with_option(postgres_url, f"statement_timeout={timeout}"), log_level="DEBUG")
    await db_session.execute(text("LOCK TABLE posts IN ACCESS EXCLUSIVE MODE"))

    async with served(app) as client:
        for query in (_UPPER, _LOWER):
            with pytest.raises(httpx.ReadTimeout):
                await client.get(f"{_URL}?q={query}", timeout=0.3)
        if not fails:
            await db_session.rollback()
    # leaving `served` waited for the searches still running
    await db_session.rollback()

    captured = capsys.readouterr()
    logged = captured.out + captured.err + caplog.text
    assert searched == ([] if fails else [_WORD, _WORD])
    assert ("QueryCanceled" in logged) is fails
    assert traces_of(_WORD, logged) == []

"""Whatever becomes of a search, the service logs do not hold what the reader typed.

Each case asks a real uvicorn, once with upper-case and once with lower-case percent-encoding.
The cases that need a database that answers are in tests/integration/test_search_privacy.py.
"""

from __future__ import annotations

import asyncio
import base64
import logging
import os
import re
import uuid
from collections import Counter
from collections.abc import Callable, Iterator
from datetime import UTC, datetime
from typing import Literal
from urllib.parse import quote

import httpx
import pytest
from fastapi import FastAPI
from starlette.types import ASGIApp, Receive, Scope, Send

from app.content.search import service
from app.content.search.index import IndexedPost, SearchIndex
from app.core.config import Settings
from app.main import create_app
from tests.service_logs import served, traces_of

_URL = "/api/v1/search"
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
type Logged = Callable[[], str]


class _FixedIndex:
    async def snapshot(self, _: object) -> list[IndexedPost]:
        return [_POST]


@pytest.fixture
def logged(capsys: pytest.CaptureFixture[str], caplog: pytest.LogCaptureFixture) -> Logged:
    """Everything the service wrote so far: its own output and what reached the logging system."""

    def read() -> str:
        captured = capsys.readouterr()
        return captured.out + captured.err + caplog.text

    return read


@pytest.fixture(autouse=True)
def _restore_log_level() -> Iterator[None]:
    level = logging.getLogger().level
    yield
    logging.getLogger().setLevel(level)


def _app(log_level: Literal["DEBUG", "INFO"] = "DEBUG") -> FastAPI:
    """Call it in the test itself: the log handler keeps the stdout of that moment."""
    app = create_app(
        Settings(
            app_env="local",
            log_level=log_level,
            # nothing listens there
            database_url="postgresql+psycopg://nobody@127.0.0.1:1/none",
        )
    )
    app.state.search_index = _FixedIndex()
    return app


def _spellings(word: str) -> list[str]:
    upper = quote(word)
    return [upper, re.sub("%..", lambda code: code[0].lower(), upper)]


async def _ask(client: httpx.AsyncClient, target: str, word: str) -> list[int]:
    """The statuses for `target` with each spelling of `word` in place of {}."""
    return [(await client.get(target.format(q))).status_code for q in _spellings(word)]


@pytest.mark.parametrize(
    ("target", "word", "status"),
    [
        pytest.param(f"{_URL}?q={{}}", _WORD, 200, id="正常"),
        pytest.param(f"{_URL}?q={{}}", "绝密词乙", 200, id="没有结果"),
        pytest.param(f"{_URL}?q={{}}", _WORD * 13, 400, id="超长"),
        pytest.param(f"{_URL}?q={{}}", "※♪※♪", 400, id="只有符号"),
        pytest.param("/api/v1/serach?q={}", _WORD, 404, id="地址写错"),
        pytest.param(f"{_URL}/?q={{}}", _WORD, 404, id="地址多了斜杠"),
        pytest.param("/?q={}", _WORD, 404, id="不在接口下的地址"),
        pytest.param("/api/v1/posts/none/related?q={}", _WORD, 404, id="没有这篇文章"),
        pytest.param(f"{_URL}?q={{}}&page=abc", _WORD, 400, id="页码不是数字"),
        pytest.param(f"{_URL}?page={{}}", _WORD, 400, id="词填进了页码"),
        pytest.param(f"{_URL}?q={{}}&page_size=51", _WORD, 400, id="每页太多"),
    ],
)
async def test_搜索词不进服务日志__答复了的请求(
    logged: Logged, target: str, word: str, status: int
) -> None:
    app = _app()
    async with served(app) as client:
        assert await _ask(client, target, word) == [status, status]

    log = logged()
    path = target.partition("?")[0]
    # the requests are in the log, by their path alone, and so is the service's own output
    assert '"logger": "uvicorn.access"' in log
    assert f'"GET {path} HTTP/1.1" {status}' in log
    assert "?" not in "".join(re.findall(r'"GET [^"]*"', log))
    # its first characters, so that a shortened copy of the long one counts too
    assert traces_of(word[:4], log) == []


@pytest.mark.parametrize(
    "target",
    [
        f"{_URL}/{{}}",
        f"{_URL}/{{}}/deeper",
        f"{_URL}/{{}}/",
        f"{_URL}/{{}}?page=1",
        f"{_URL}//{{}}",
        "/api/v1//search/{}",
        "//api/v1/search/{}",
        f"{_URL}%2F{{}}",
        f"{_URL}%2f{{}}",
        f"{_URL}%252F{{}}",
        f"{_URL}%5C{{}}",
        f"{_URL}%3Fq={{}}",
        f"{_URL}%23{{}}",
        "/api/v1/%73earch/{}",
        "/api/v1/Search/{}",
        "/api/v1/x/%2E%2E/search/{}",
    ],
)
async def test_搜索词不进服务日志__词写在路径里(logged: Logged, target: str) -> None:
    app = _app()
    async with served(app) as client:
        assert await _ask(client, target, _WORD) == [404, 404]

    log = logged()
    assert log.count(f'"GET {_URL} HTTP/1.1" 404') >= 2
    assert traces_of(_WORD, log) == []


@pytest.mark.parametrize(
    ("target", "path"),
    [
        (f"{_URL}?q={{}}", _URL),
        (f"{_URL}/{{}}", _URL),
        (f"{_URL}%2F{{}}?q={{}}", _URL),
        ("/api/v1/posts/none?q={}", "/api/v1/posts/none"),
    ],
)
async def test_搜索词不进服务日志__WebSocket握手(logged: Logged, target: str, path: str) -> None:
    # at DEBUG the websockets library also writes down everything it receives
    app = _app("INFO")
    async with served(app) as client:
        # made at run time: a key written out here reads as a secret to the secret scan
        key = base64.b64encode(os.urandom(16)).decode()
        for query in _spellings(_WORD):
            reader, writer = await asyncio.open_connection(
                client.base_url.host, client.base_url.port
            )
            writer.write(
                f"GET {target.replace('{}', query)} HTTP/1.1\r\nHost: x\r\n"
                "Connection: Upgrade\r\nUpgrade: websocket\r\nSec-WebSocket-Version: 13\r\n"
                f"Sec-WebSocket-Key: {key}\r\n\r\n".encode()
            )
            async with asyncio.timeout(10):
                assert b" 403 " in await reader.readline()
            writer.close()

    log = logged()
    assert f'"WebSocket {path}" 403' in log
    assert traces_of(_WORD, log) == []


@pytest.mark.parametrize(
    "path",
    [
        f"{_URL}/",
        "/api/v1/searches/abc",
        "/api/v1/search-old/abc",
        "/api/v1/posts/search/abc",
        "/api/v1/posts/%E7%BB%9D%2Fabc",
        "/search/abc",
        "/api/v1//posts/abc%20d/",
    ],
)
async def test_访问日志__别的路径照旧原样记(logged: Logged, path: str) -> None:
    app = _app()
    async with served(app) as client:
        assert (await client.get(path)).status_code == 404

    assert f'"GET {path} HTTP/1.1" 404' in logged()


async def test_搜索词不进服务日志__被限流(logged: Logged) -> None:
    app = _app()
    async with served(app) as client:
        for _ in range(60):
            await client.get(_URL, params={"q": "a"})
        assert await _ask(client, f"{_URL}?q={{}}", _WORD) == [429, 429]

    log = logged()
    assert f'"GET {_URL} HTTP/1.1" 429' in log
    assert traces_of(_WORD, log) == []


def _broken(*_: object) -> None:
    try:
        raise ValueError(_WORD)
    except ValueError as cause:
        error = RuntimeError(f"cannot search {_WORD} {quote(_WORD)}")
        error.add_note(_WORD)
        raise error from cause


@pytest.mark.parametrize("step", ["term_patterns", "matches", "mark", "snippet"])
async def test_搜索词不进服务日志__后端报500(
    step: str, monkeypatch: pytest.MonkeyPatch, logged: Logged
) -> None:
    app = _app()
    monkeypatch.setattr(service, step, _broken)

    async with served(app) as client:
        assert await _ask(client, f"{_URL}?q={{}}", _WORD) == [500, 500]
        response = await client.get(_URL, params={"q": _WORD})

    log = logged()
    # the fault is still reported: what kind it was, and where
    assert "unhandled error" in log
    assert "RuntimeError" in log
    assert "in _broken" in log
    assert f'"GET {_URL} HTTP/1.1" 500' in log
    assert traces_of(_WORD, log) == []
    assert traces_of(_WORD, response.text) == []


async def test_搜索词不进服务日志__数据库连不上(logged: Logged) -> None:
    app = _app()
    app.state.search_index = SearchIndex()

    async with served(app) as client:
        assert await _ask(client, f"{_URL}?q={{}}", _WORD) == [500, 500]

    log = logged()
    assert "OperationalError" in log
    assert f'"GET {_URL} HTTP/1.1" 500' in log
    assert traces_of(_WORD, log) == []


class _HeldIndex(_FixedIndex):
    """Answers only when told to, so that the reader can leave first."""

    def __init__(self) -> None:
        self.asked = asyncio.Event()
        self.released = asyncio.Event()

    async def snapshot(self, _: object) -> list[IndexedPost]:
        self.asked.set()
        await self.released.wait()
        return [_POST]


class _Watched:
    """Keeps what tells whether the reader is still there, and the searches that ended."""

    receive: Receive
    ended: list[str]

    def __init__(self, app: ASGIApp) -> None:
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return
        _Watched.receive = receive
        try:
            await self.app(scope, receive, send)
            _Watched.ended.append("answered")
        except Exception as error:
            _Watched.ended.append(type(error).__name__)
            raise


@pytest.mark.parametrize("fails", [False, True], ids=["照常搜完", "接着出错"])
async def test_搜索词不进服务日志__浏览器中途断开(
    fails: bool, monkeypatch: pytest.MonkeyPatch, logged: Logged
) -> None:
    app = _app()
    if fails:
        monkeypatch.setattr(service, "matches", _broken)
    app.add_middleware(_Watched)
    _Watched.ended = []

    async with served(app) as client:
        for query in _spellings(_WORD):
            index = app.state.search_index = _HeldIndex()
            _, writer = await asyncio.open_connection(client.base_url.host, client.base_url.port)
            writer.write(f"GET {_URL}?q={query} HTTP/1.1\r\nHost: x\r\n\r\n".encode())
            async with asyncio.timeout(10):
                await index.asked.wait()
                writer.close()
                while (await _Watched.receive())["type"] != "http.disconnect":
                    pass
            index.released.set()
    # leaving `served` waits for the searches still running

    log = logged()
    assert _Watched.ended == ["SearchFailed" if fails else "answered"] * 2
    assert ("RuntimeError" in log) is fails
    assert traces_of(_WORD, log) == []

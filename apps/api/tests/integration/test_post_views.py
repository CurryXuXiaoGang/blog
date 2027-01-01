"""post-views: the two endpoints against a real database (design D8, D15, D30)."""

from __future__ import annotations

import asyncio
import uuid
from collections.abc import AsyncGenerator
from contextlib import asynccontextmanager
from datetime import UTC, date, datetime, timedelta

import pytest
from fastapi import FastAPI
from httpx import ASGITransport, AsyncClient, Response
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from app import main
from app.content import services
from app.content.interactions import repositories, views_router, views_service
from app.content.models import PostSlug, PostStatus
from app.core.config import Settings
from app.main import create_app
from tests.integration.posts_factory import make_post
from tests.integration.test_credential_privacy import _everything_stored

_SITE = "https://blog.curryxu.com"
_T = datetime(2026, 1, 1, 8, 0, tzinfo=UTC)
_ADDRESS = "203.0.113.7"
_BROWSER = "Mozilla/5.0 (Macintosh) Firefox/140.0"


@asynccontextmanager
async def _running(postgres_url: str, **settings: object) -> AsyncGenerator[FastAPI]:
    app = create_app(Settings(app_env="local", database_url=postgres_url, **settings))  # type: ignore[arg-type]
    async with app.router.lifespan_context(app):
        yield app


@pytest.fixture
async def app(postgres_url: str) -> AsyncGenerator[FastAPI]:
    async with _running(postgres_url, view_count_enabled=True) as app:
        # held still, so that no rate window closes and no day turns during a test
        app.state.clock = lambda: _T
        yield app


def _from(app: FastAPI, address: str = _ADDRESS) -> AsyncClient:
    return AsyncClient(
        transport=ASGITransport(app=app, client=(address, 1234)), base_url="http://test"
    )


async def _view(
    app: FastAPI,
    slug: str = "a",
    *,
    address: str = _ADDRESS,
    browser: str = _BROWSER,
    origin: str | None = _SITE,
) -> Response:
    headers = {"User-Agent": browser}
    if origin is not None:
        headers["Origin"] = origin
    async with _from(app, address) as client:
        return await client.post(f"/api/v1/posts/{slug}/views", headers=headers)


async def _stats(app: FastAPI, slug: str = "a", **headers: str) -> Response:
    async with _from(app) as client:
        return await client.get(f"/api/v1/posts/{slug}/stats", headers=headers)


async def _views(app: FastAPI, slug: str = "a") -> int:
    response = await _stats(app, slug)
    assert response.status_code == 200, response.text
    views: int = response.json()["views"]
    return views


async def _rows(session: AsyncSession) -> int:
    await session.rollback()
    return int((await session.execute(text("SELECT count(*) FROM post_view_counts"))).scalar_one())


async def test_阅读量默认关闭__默认关闭时的接口__404且不取地址不写库(
    postgres_url: str, db_session: AsyncSession, monkeypatch: pytest.MonkeyPatch
) -> None:
    await make_post(db_session, "a", published_at=_T)

    def _forbidden(*args: object, **kwargs: object) -> None:
        raise AssertionError("must not be reached while switched off")

    async with _running(postgres_url) as app:
        assert app.state.settings.view_count_enabled is False
        with monkeypatch.context() as patched:
            patched.setattr(views_router, "client_ip", _forbidden)
            patched.setattr(app.state.view_address_rate, "take", _forbidden)
            patched.setattr(app.state.view_site_rate, "take", _forbidden)
            patched.setattr(AsyncSession, "execute", _forbidden)

            responses = [
                await _stats(app),
                await _view(app),
                await _view(app, origin="https://evil.example"),
                await _view(app, "no-such-post"),
            ]

    assert [r.status_code for r in responses] == [404] * 4, [r.text for r in responses]
    assert await _rows(db_session) == 0


async def test_停留后计一次阅读__计数加一(app: FastAPI, db_session: AsyncSession) -> None:
    post = await make_post(db_session, "a", published_at=_T)
    before = post.updated_at
    assert await _views(app) == 0

    response = await _view(app)

    assert response.status_code == 204, response.text
    assert await _views(app) == 1
    await db_session.refresh(post)
    assert post.updated_at == before


async def test_文章页显示阅读量__计数带ETag(app: FastAPI, db_session: AsyncSession) -> None:
    await make_post(db_session, "a", published_at=_T)

    first = await _stats(app)
    assert first.json() == {"views": 0}
    assert first.headers["Cache-Control"] == "no-cache"
    etag = first.headers["ETag"]
    assert (await _stats(app, **{"If-None-Match": etag})).status_code == 304

    await _view(app)

    changed = await _stats(app, **{"If-None-Match": etag})
    assert changed.status_code == 200 and changed.json() == {"views": 1}


async def test_当天重复打开__阅读量不变_次日再读再加一(
    app: FastAPI, db_session: AsyncSession
) -> None:
    await make_post(db_session, "a", published_at=_T)
    await _view(app)

    again = await _view(app)
    assert again.status_code == 204
    assert await _views(app) == 1

    app.state.clock = lambda: _T + timedelta(days=1)
    await _view(app)
    assert await _views(app) == 2


async def test_同一访问者当天只计一次__同时到达的相同请求只计一次(
    app: FastAPI, db_session: AsyncSession
) -> None:
    await make_post(db_session, "a", published_at=_T)

    responses = await asyncio.gather(*(_view(app) for _ in range(10)))

    assert [r.status_code for r in responses] == [204] * 10
    assert await _views(app) == 1


async def test_同一访问者当天只计一次__改地址后计数不变(
    app: FastAPI, db_session: AsyncSession
) -> None:
    post = await make_post(db_session, "a", published_at=_T)
    await _view(app)

    current = await db_session.get(PostSlug, "a")
    assert current
    current.is_current = False
    await db_session.commit()
    db_session.add(PostSlug(slug="b", post_id=post.id, is_current=True))
    await db_session.commit()

    assert await _views(app, "b") == 1
    await _view(app, "b")
    assert await _views(app, "b") == 1


@pytest.mark.parametrize(
    "browser",
    [
        "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)",
        "Baiduspider",
        "SomeCRAWLER/1.0",
        "Yahoo! Slurp",
    ],
)
async def test_限制刷阅读量__爬虫不计(app: FastAPI, db_session: AsyncSession, browser: str) -> None:
    await make_post(db_session, "a", published_at=_T)

    response = await _view(app, browser=browser)

    assert response.status_code == 204
    assert await _views(app) == 0


@pytest.mark.parametrize("origin", ["https://evil.example", "https://curryxu.com", "null", None])
async def test_限制刷阅读量__跨站请求__403(
    app: FastAPI, db_session: AsyncSession, origin: str | None
) -> None:
    await make_post(db_session, "a", published_at=_T)

    response = await _view(app, origin=origin)

    assert response.status_code == 403
    assert response.headers["content-type"] == "application/problem+json"
    assert response.json()["code"] == "origin_not_allowed"
    assert await _views(app) == 0


async def test_限制刷阅读量__单一地址超限__429带RetryAfter(
    app: FastAPI, db_session: AsyncSession
) -> None:
    await make_post(db_session, "a", published_at=_T)
    for number in range(30):
        assert (await _view(app, browser=f"browser-{number}")).status_code == 204

    refused = await _view(app, browser="browser-30")

    assert refused.status_code == 429
    assert refused.headers["Retry-After"] == "60"
    assert refused.headers["content-type"] == "application/problem+json"
    assert await _views(app) == 30
    # another address is not affected
    assert (await _view(app, address="203.0.113.8")).status_code == 204
    assert await _views(app) == 31
    # what the address limit refused took nothing from the site's 600: 31 are used
    rate = app.state.view_site_rate
    assert [rate.take(_T) for _ in range(569)] == [0] * 569
    assert rate.take(_T) > 0


async def test_限制刷阅读量__全站超限__429且不计数(app: FastAPI, db_session: AsyncSession) -> None:
    await make_post(db_session, "a", published_at=_T)
    for _ in range(599):
        app.state.view_site_rate.take(_T)

    assert (await _view(app, address="203.0.113.1")).status_code == 204
    refused = await _view(app, address="203.0.113.2")

    assert refused.status_code == 429 and refused.headers["Retry-After"] == "60"
    assert await _views(app) == 1


@pytest.mark.parametrize("slug", ["gone", "draft", "no-such-post", "bad%00slug"])
async def test_下线文章的计数__404(app: FastAPI, db_session: AsyncSession, slug: str) -> None:
    await make_post(db_session, "gone", status=PostStatus.UNPUBLISHED, published_at=_T)
    await make_post(db_session, "draft", status=PostStatus.DRAFT, published_at=None)
    async with _from(app) as client:
        nonexistent = await client.get("/api/v1/posts/never-was/stats")

    for response in (await _stats(app, slug), await _view(app, slug)):
        assert response.status_code == 404
        assert response.json() == nonexistent.json()
        assert response.headers["Cache-Control"] == "no-store"
    assert await _rows(db_session) == 0


async def test_不留标识__无SetCookie且表里无地址(app: FastAPI, db_session: AsyncSession) -> None:
    await make_post(db_session, "a", published_at=_T)

    counted = await _view(app)
    read = await _stats(app)

    assert "set-cookie" not in counted.headers and "set-cookie" not in read.headers
    assert await _rows(db_session) == 1
    stored = str(await _everything_stored(db_session))
    assert _ADDRESS not in stored and "Firefox" not in stored


async def test_内存里的记录按时清除__查文章时跨过零点_摘要记在新的一天(
    app: FastAPI, db_session: AsyncSession, monkeypatch: pytest.MonkeyPatch
) -> None:
    await make_post(db_session, "a", published_at=_T)
    # midnight in Asia/Shanghai
    midnight = datetime(2026, 1, 1, 16, 0, tzinfo=UTC)
    now = midnight - timedelta(seconds=1)
    app.state.clock = lambda: now
    lookup = services.published_id

    async def crossing(session: AsyncSession, slug: str) -> uuid.UUID:
        nonlocal now
        post_id = await lookup(session, slug)
        now = midnight
        app.state.view_dedupe.expire(now)  # the clearing pass, while the request still waits
        return post_id

    with monkeypatch.context() as patched:
        patched.setattr(views_service, "published_id", crossing)
        assert (await _view(app)).status_code == 204

    assert app.state.view_dedupe._day == date(2026, 1, 2)
    assert await _views(app) == 1


async def test_内存里的记录按时清除__清除任务在应用启动后运行(
    postgres_url: str, monkeypatch: pytest.MonkeyPatch
) -> None:
    wake, slept = asyncio.Event(), asyncio.Event()

    async def sleep(seconds: float) -> None:
        slept.set()
        await wake.wait()
        wake.clear()

    monkeypatch.setattr(views_service, "sleep", sleep)

    async with _running(postgres_url, view_count_enabled=True) as app:
        app.state.view_dedupe.first_today(_ADDRESS, _BROWSER, uuid.UUID(int=1), _T)
        app.state.view_address_rate.take(_ADDRESS, _T)
        app.state.clock = lambda: _T + timedelta(days=1)
        async with asyncio.timeout(5):
            await slept.wait()
            slept.clear()
            wake.set()
            await slept.wait()  # the pass is over

        assert not app.state.view_dedupe._seen and app.state.view_dedupe._salt == b""
        assert not app.state.view_address_rate._counters


async def test_内存里的记录按时清除__开关关闭时不启动清除任务(
    postgres_url: str, monkeypatch: pytest.MonkeyPatch
) -> None:
    started: list[object] = []

    async def run_expiry(*args: object) -> None:
        started.append(args)

    monkeypatch.setattr(main, "run_expiry", run_expiry)

    async with _running(postgres_url):
        await asyncio.sleep(0)

    assert started == []


# midnight in Asia/Shanghai
_MIDNIGHT = datetime(2026, 1, 1, 16, 0, tzinfo=UTC)


async def _days(session: AsyncSession) -> list[tuple[date, int]]:
    await session.rollback()
    result = await session.execute(text("SELECT day, views FROM site_view_days ORDER BY day"))
    return [(day, views) for day, views in result]


async def test_全站每天阅读总数__一起加一(app: FastAPI, db_session: AsyncSession) -> None:
    await make_post(db_session, "a", published_at=_T)
    await make_post(db_session, "b", published_at=_T)

    await _view(app, "a")
    await _view(app, "b", address="203.0.113.8")

    assert await _days(db_session) == [(date(2026, 1, 1), 2)]
    assert await _views(app, "a") == 1 and await _views(app, "b") == 1


async def test_全站每天阅读总数__不计阅读时总数不变(app: FastAPI, db_session: AsyncSession) -> None:
    await make_post(db_session, "a", published_at=_T)
    await make_post(db_session, "gone", status=PostStatus.UNPUBLISHED, published_at=_T)
    await _view(app)

    assert (await _view(app)).status_code == 204
    assert (await _view(app, browser="Baiduspider")).status_code == 204
    assert (await _view(app, "gone")).status_code == 404
    while not app.state.view_site_rate.take(_T):
        pass
    assert (await _view(app, address="203.0.113.8")).status_code == 429

    assert await _days(db_session) == [(date(2026, 1, 1), 1)]


async def test_全站每天阅读总数__北京时间跨天(app: FastAPI, db_session: AsyncSession) -> None:
    await make_post(db_session, "a", published_at=_T)
    app.state.clock = lambda: _MIDNIGHT - timedelta(seconds=1)
    await _view(app)

    app.state.clock = lambda: _MIDNIGHT
    await _view(app)

    assert await _days(db_session) == [(date(2026, 1, 1), 1), (date(2026, 1, 2), 1)]


async def test_全站每天阅读总数__北京时间跨天_记在去重用的那一天(
    app: FastAPI, db_session: AsyncSession, monkeypatch: pytest.MonkeyPatch
) -> None:
    await make_post(db_session, "a", published_at=_T)
    add_view = repositories.add_view
    # the service holds the clock it was given, so that one has to move, not be replaced
    now = [_MIDNIGHT - timedelta(seconds=1)]

    async def advancing(session: AsyncSession, post_id: uuid.UUID) -> None:
        await add_view(session, post_id)
        now[0] = _MIDNIGHT

    monkeypatch.setattr(repositories, "add_view", advancing)
    app.state.clock = lambda: now[0]

    await _view(app)

    assert await _days(db_session) == [(date(2026, 1, 1), 1)]


async def test_全站每天阅读总数__开关关闭时不记(
    postgres_url: str, db_session: AsyncSession
) -> None:
    await make_post(db_session, "a", published_at=_T)

    async with _running(postgres_url) as app:
        response = await _view(app)

    assert response.status_code == 404
    assert await _days(db_session) == []


async def test_全站每天阅读总数__写入失败两者都不加(
    app: FastAPI, db_session: AsyncSession, monkeypatch: pytest.MonkeyPatch
) -> None:
    await make_post(db_session, "a", published_at=_T)

    async def failing(session: AsyncSession, day: date) -> None:
        raise RuntimeError("the day cannot be written")

    monkeypatch.setattr(repositories, "add_site_view", failing)

    with pytest.raises(RuntimeError, match="the day cannot be written"):
        await _view(app)

    assert await _views(app) == 0
    assert await _days(db_session) == []


async def test_全站每天阅读总数__同时到达的计数一个不丢(
    app: FastAPI, db_session: AsyncSession
) -> None:
    await make_post(db_session, "a", published_at=_T)
    await make_post(db_session, "b", published_at=_T)

    responses = await asyncio.gather(
        *(_view(app, "ab"[n % 2], address=f"203.0.113.{n}") for n in range(10))
    )

    assert [r.status_code for r in responses] == [204] * 10
    assert await _days(db_session) == [(date(2026, 1, 1), 10)]
    assert await _views(app, "a") + await _views(app, "b") == 10


async def test_全站每天阅读总数__记录只有日期和次数(app: FastAPI, db_session: AsyncSession) -> None:
    await make_post(db_session, "a", published_at=_T)
    await _view(app)

    await db_session.rollback()
    result = await db_session.execute(text("SELECT * FROM site_view_days"))

    assert list(result.keys()) == ["day", "views"]

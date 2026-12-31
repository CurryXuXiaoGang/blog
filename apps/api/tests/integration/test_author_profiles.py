from __future__ import annotations

from collections.abc import AsyncIterator
from datetime import UTC, datetime

import httpx
import pytest
from sqlalchemy.ext.asyncio import AsyncSession

from app.content.authors.models import AuthorProfile
from tests.integration.admin_client import AUTHOR, WRITER, WRITER_B, admin_client, build_app
from tests.integration.posts_factory import make_post

_DAY = [datetime(2026, 12, day, tzinfo=UTC) for day in range(1, 10)]


@pytest.fixture
async def reader(postgres_url: str) -> AsyncIterator[httpx.AsyncClient]:
    """An anonymous caller of the app with the feature switched on."""
    app = build_app(postgres_url, author_profiles_enabled=True)
    async with admin_client(postgres_url, app=app, cookie=None, origin=None) as client:
        yield client


async def _profile(
    session: AsyncSession, handle: str, name: str, *, user_id: str | None, bio: str = ""
) -> None:
    # the migrated owner row does not survive the cleanup after each test
    session.add(AuthorProfile(user_id=user_id, handle=handle, name=name, bio=bio))
    await session.commit()


async def test_作者公开资料__公开接口不带账号信息(
    reader: httpx.AsyncClient, db_session: AsyncSession
) -> None:
    await _profile(db_session, "linyi", "林一", user_id=WRITER, bio="写一点方法和工具")
    await make_post(db_session, "a", published_at=_DAY[0], user_id=WRITER)
    expected = {"handle": "linyi", "name": "林一", "bio": "写一点方法和工具", "postCount": 1}

    listed = await reader.get("/api/v1/authors")
    one = await reader.get("/api/v1/authors/linyi")

    assert (listed.status_code, listed.json()) == (200, {"items": [expected]})
    assert (one.status_code, one.json()) == (200, expected)
    assert WRITER not in listed.text + one.text
    assert AUTHOR not in listed.text + one.text


async def test_作者主页__只列本人已发布的文章__篇数(
    reader: httpx.AsyncClient, db_session: AsyncSession
) -> None:
    await _profile(db_session, "curry", "curry", user_id=None)
    await _profile(db_session, "linyi", "林一", user_id=WRITER)
    for slug, status, owner in (
        ("a", "published", WRITER),
        ("b", "published", WRITER),
        ("c", "draft", WRITER),
        ("d", "unpublished", WRITER),
        ("e", "published", None),
    ):
        at = None if status == "draft" else _DAY[0]
        await make_post(db_session, slug, status=status, published_at=at, user_id=owner)

    assert (await reader.get("/api/v1/authors/linyi")).json()["postCount"] == 2
    assert (await reader.get("/api/v1/authors/curry")).json()["postCount"] == 1


async def test_首页作者列表__站长排第一其余按首次发布时间(
    reader: httpx.AsyncClient, db_session: AsyncSession
) -> None:
    await _profile(db_session, "curry", "curry", user_id=None)
    await _profile(db_session, "aa-late", "后来", user_id=WRITER)
    await _profile(db_session, "zz-early", "先来", user_id=WRITER_B)
    await make_post(db_session, "late", published_at=_DAY[3], user_id=WRITER)
    await make_post(db_session, "early", published_at=_DAY[1], user_id=WRITER_B)
    # a newer post must not move an author back
    await make_post(db_session, "newer", published_at=_DAY[5], user_id=WRITER_B)
    await make_post(db_session, "owner", published_at=_DAY[4])

    items = (await reader.get("/api/v1/authors")).json()["items"]

    assert [item["handle"] for item in items] == ["curry", "zz-early", "aa-late"]


async def test_作者主页__没有已发布文章(
    reader: httpx.AsyncClient, db_session: AsyncSession
) -> None:
    await _profile(db_session, "yi", "乙", user_id=WRITER)
    await make_post(db_session, "draft", status="draft", published_at=None, user_id=WRITER)

    one = await reader.get("/api/v1/authors/yi")
    listed = await reader.get("/api/v1/authors")

    assert (one.status_code, one.json()["postCount"]) == (200, 0)
    assert listed.json() == {"items": []}


@pytest.mark.parametrize("handle", ["nobody", "NOBODY", "a%00b"])
async def test_作者主页__不存在(reader: httpx.AsyncClient, handle: str) -> None:
    response = await reader.get(f"/api/v1/authors/{handle}")

    assert response.status_code == 404
    assert response.headers["content-type"] == "application/problem+json"
    assert response.headers["cache-control"] == "no-store"


async def test_作者公开资料__可缓存并支持304(
    reader: httpx.AsyncClient, db_session: AsyncSession
) -> None:
    await _profile(db_session, "curry", "curry", user_id=None)

    for path in ("/api/v1/authors", "/api/v1/authors/curry"):
        first = await reader.get(path)
        again = await reader.get(path, headers={"If-None-Match": first.headers["etag"]})

        assert first.headers["cache-control"] == "no-cache"
        assert again.status_code == 304


async def test_作者资料功能开关__默认关闭(
    postgres_url: str, db_session: AsyncSession, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.delenv("AUTHOR_PROFILES_ENABLED", raising=False)
    await _profile(db_session, "curry", "curry", user_id=None)
    await make_post(db_session, "a", published_at=_DAY[0])

    async with admin_client(postgres_url, cookie=None, origin=None) as client:
        for path in ("/api/v1/authors", "/api/v1/authors/curry"):
            response = await client.get(path)

            assert response.status_code == 404
            assert response.headers["content-type"] == "application/problem+json"
            assert response.headers["cache-control"] == "no-store"
            assert "curry" not in response.text

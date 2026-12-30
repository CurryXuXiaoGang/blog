from __future__ import annotations

from datetime import UTC, datetime, timedelta
from typing import Any

import pytest
from httpx import AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession

from app.content.models import Post, PostStatus, PostWorkingCopy
from tests.integration.posts_factory import make_post

_POSTS = "/api/v1/posts"
_TAGS = "/api/v1/tags"
_MONTHS = "/api/v1/months"
_ORIGIN = "https://curryxu.com"
_T = datetime(2026, 1, 1, 8, 0, tzinfo=UTC)


@pytest.fixture(autouse=True)
def _default_site_config(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.delenv("CORS_ALLOW_ORIGIN", raising=False)
    monkeypatch.delenv("PUBLIC_SITE_URL", raising=False)


async def _post(
    session: AsyncSession, slug: str, *tags: str, day: int = 0, status: str = "published"
) -> Post:
    return await make_post(
        session, slug, status=status, published_at=_T + timedelta(days=day), tags=tags
    )


async def _get(client: AsyncClient, url: str, **params: str | int) -> dict[str, Any]:
    response = await client.get(url, params=params)
    assert response.status_code == 200, response.text
    body: dict[str, Any] = response.json()
    return body


async def _slugs(client: AsyncClient, **params: str | int) -> list[str]:
    return [item["slug"] for item in (await _get(client, _POSTS, **params))["items"]]


async def test_全部标签页__只统计已发布(client: AsyncClient, db_session: AsyncSession) -> None:
    await _post(db_session, "a", "示例", "FastAPI", day=1)
    await _post(db_session, "b", "示例", day=2)
    await _post(db_session, "draft", "秘密", "示例", status=PostStatus.DRAFT)
    await _post(db_session, "gone", "秘密", "示例", status=PostStatus.UNPUBLISHED)

    assert await _get(client, _TAGS) == {
        "items": [{"name": "示例", "count": 2}, {"name": "FastAPI", "count": 1}]
    }


async def test_全部标签页__没有标签(client: AsyncClient, db_session: AsyncSession) -> None:
    await _post(db_session, "a")

    assert await _get(client, _TAGS) == {"items": []}


async def test_全部标签页__同数按匹配键排(client: AsyncClient, db_session: AsyncSession) -> None:
    # by stored spelling "Zeta" would come before "alpha"
    await _post(db_session, "a", "机器学习", "Zeta", "alpha")

    body = await _get(client, _TAGS)

    assert [item["name"] for item in body["items"]] == ["alpha", "Zeta", "机器学习"]


async def test_全部标签页__写法取首次发布时间最新那篇(
    client: AsyncClient, db_session: AsyncSession
) -> None:
    await _post(db_session, "newest", "FastAPI", day=3)
    # saved after it and updated later, but first published earlier
    await make_post(
        db_session,
        "older",
        published_at=_T,
        updated_at=_T + timedelta(days=9),
        tags=["fast api"],
    )

    expected = {"items": [{"name": "FastAPI", "count": 2}]}
    assert await _get(client, _TAGS) == expected
    assert await _get(client, _TAGS, name="fastapi") == expected


@pytest.mark.parametrize("name", ["fastapi", "ｆａｓｔ　api", " Fast API "])
async def test_单个标签的文章__大小写全半角与空白都命中(
    client: AsyncClient, db_session: AsyncSession, name: str
) -> None:
    await _post(db_session, "a", "FastAPI", day=1)
    await _post(db_session, "b", "机器学习", day=2)
    await _post(db_session, "c", "机器学习", "FastAPI", day=3)

    assert await _get(client, _TAGS, name=name) == {"items": [{"name": "FastAPI", "count": 2}]}
    assert await _slugs(client, tag=name) == ["c", "a"]


async def test_单个标签的文章__带符号的标签(client: AsyncClient, db_session: AsyncSession) -> None:
    await _post(db_session, "a", "C#", "A/B", "问&答")

    for name in ("C#", "A/B", "问&答"):
        assert await _get(client, _TAGS, name=name) == {"items": [{"name": name, "count": 1}]}
        assert await _slugs(client, tag=name) == ["a"]


@pytest.mark.parametrize("name", ["nope", "", "   ", "\x00", "a\x00", "示\n例"])
async def test_单个标签的文章__不存在的名称是零篇(
    client: AsyncClient, db_session: AsyncSession, name: str
) -> None:
    await _post(db_session, "a", "示例", "a")

    assert await _get(client, _TAGS, name=name) == {"items": []}
    body = await _get(client, _POSTS, tag=name)
    assert (body["items"], body["total"]) == ([], 0)


async def test_单个标签的文章__分页(client: AsyncClient, db_session: AsyncSession) -> None:
    for n in range(1, 12):
        await _post(db_session, f"p{n}", "示例", day=n)
    await _post(db_session, "other", day=20)

    body = await _get(client, _POSTS, tag="示例", page=2)

    assert [item["slug"] for item in body["items"]] == ["p1"]
    assert (body["page"], body["pageSize"], body["total"]) == (2, 10, 11)
    huge = await _get(client, _POSTS, tag="示例", page=10**30)
    assert (huge["items"], huge["total"]) == ([], 11)


async def test_按月归档页__按上海时区分月(client: AsyncClient, db_session: AsyncSession) -> None:
    await make_post(
        db_session,
        "december",
        published_at=datetime(2026, 11, 30, 17, 0, tzinfo=UTC),
        updated_at=datetime(2027, 1, 15, tzinfo=UTC),
    )
    await make_post(db_session, "november", published_at=datetime(2026, 11, 30, 15, 59, tzinfo=UTC))

    assert await _get(client, _MONTHS) == {
        "items": [{"month": "2026-12", "count": 1}, {"month": "2026-11", "count": 1}]
    }
    assert await _slugs(client, month="2026-12") == ["december"]
    assert await _slugs(client, month="2026-11") == ["november"]
    assert await _slugs(client, month="2027-01") == []


async def test_按月归档页__按从新到旧列出篇数(
    client: AsyncClient, db_session: AsyncSession
) -> None:
    await _post(db_session, "jan1", day=1)
    await _post(db_session, "jan2", day=2)
    await _post(db_session, "mar", day=70)

    assert await _get(client, _MONTHS) == {
        "items": [{"month": "2026-03", "count": 1}, {"month": "2026-01", "count": 2}]
    }
    body = await _get(client, _POSTS, month="2026-01", page_size=1, page=2)
    assert [item["slug"] for item in body["items"]] == ["jan1"]
    assert body["total"] == 2


async def test_按月归档页__只有草稿时没有月份(
    client: AsyncClient, db_session: AsyncSession
) -> None:
    await _post(db_session, "draft", status=PostStatus.DRAFT)

    assert await _get(client, _MONTHS) == {"items": []}


@pytest.mark.parametrize(
    "query",
    [
        "month=2026-13",
        "month=2026-00",
        "month=abc",
        "month=",
        "month=2026-1",
        "month=2026-01-01",
        "month=2026-01%0A",
        "month=%00",
        "month=%EF%BC%92026-01",
        "month=2026-01&month=2026-01",
        "month=abc&month=2026-01",
    ],
)
async def test_按月归档页__不合法的月份是400(client: AsyncClient, query: str) -> None:
    response = await client.get(f"{_POSTS}?{query}")

    assert response.status_code == 400
    assert response.headers["content-type"].startswith("application/problem+json")


async def test_按月归档页__合法但没有文章的月份是零篇(
    client: AsyncClient, db_session: AsyncSession
) -> None:
    await _post(db_session, "a")

    for month in ("2000-01", "0000-01", "9999-12"):
        body = await _get(client, _POSTS, month=month)
        assert (body["items"], body["total"]) == ([], 0)


async def test_浏览接口__读者看不到草稿下线与未更新的标签(
    client: AsyncClient, db_session: AsyncSession
) -> None:
    live = await _post(db_session, "live", "公开", day=0)
    db_session.add(
        PostWorkingCopy(id=live.id, slug="live", title="待更新", tags=["公开", "待更新"])
    )
    await db_session.commit()
    # two months that no published post has
    await _post(db_session, "draft", "草稿独有", "公开", day=40, status=PostStatus.DRAFT)
    await _post(db_session, "gone", "下线独有", "公开", day=70, status=PostStatus.UNPUBLISHED)

    assert await _get(client, _TAGS) == {"items": [{"name": "公开", "count": 1}]}
    assert await _get(client, _TAGS, name="公开") == {"items": [{"name": "公开", "count": 1}]}
    for hidden in ("待更新", "草稿独有", "下线独有"):
        assert await _get(client, _TAGS, name=hidden) == {"items": []}
        assert await _slugs(client, tag=hidden) == []
    assert await _slugs(client, tag="公开") == ["live"]
    assert await _get(client, _MONTHS) == {"items": [{"month": "2026-01", "count": 1}]}
    assert await _slugs(client, month="2026-01") == ["live"]
    assert await _slugs(client, month="2026-02") == []
    assert await _slugs(client, month="2026-03") == []
    listed = await _get(client, _POSTS, month="2026-01")
    assert [item["title"] for item in listed["items"]] == ["live"]


@pytest.mark.parametrize(
    "url", [_TAGS, f"{_TAGS}?name=a", _MONTHS, f"{_POSTS}?tag=a", f"{_POSTS}?month=2026-01"]
)
async def test_浏览接口__缓存校验与304(
    client: AsyncClient, db_session: AsyncSession, url: str
) -> None:
    post = await _post(db_session, "one", "a")
    first = await client.get(url)
    etag = first.headers["etag"]
    assert first.headers["cache-control"] == "no-cache"

    cached = await client.get(url, headers={"If-None-Match": etag})
    assert (cached.status_code, cached.content) == (304, b"")
    assert cached.headers["etag"] == etag
    assert cached.headers["cache-control"] == "no-cache"

    post.status = PostStatus.UNPUBLISHED
    await db_session.commit()
    fresh = await client.get(url, headers={"If-None-Match": etag})
    assert fresh.status_code == 200
    assert fresh.json()["items"] == []


async def test_浏览接口__标签与月份接口不放行跨站读取(
    client: AsyncClient, db_session: AsyncSession
) -> None:
    await _post(db_session, "a", "a")

    for url in (_TAGS, _MONTHS):
        response = await client.get(url, headers={"Origin": _ORIGIN})
        assert response.status_code == 200
        assert "access-control-allow-origin" not in response.headers

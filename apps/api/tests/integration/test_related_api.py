from __future__ import annotations

from datetime import UTC, datetime, timedelta

from httpx import AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession

from app.content.models import Post, PostStatus, PostWorkingCopy
from tests.integration.posts_factory import make_post

_T = datetime(2026, 1, 1, 8, 0, tzinfo=UTC)

# (title, summary, body): the first two share a subject, and so do the last two
_POSTS = {
    "jia": ("数据库索引入门", "索引怎样加快查询", "数据库索引让查询少读几页"),
    "yi": ("数据库索引进阶", "联合索引与查询", "数据库索引的列顺序影响查询"),
    "bing": ("红烧肉", "家常做饭", "五花肉焯水后小火慢炖"),
    "ding": ("番茄炒蛋", "快手做饭", "鸡蛋打散后大火快炒"),
}


async def _make_all(session: AsyncSession, *slugs: str) -> dict[str, Post]:
    made: dict[str, Post] = {}
    for day, slug in enumerate(slugs):
        title, summary, body = _POSTS[slug]
        made[slug] = await make_post(
            session,
            slug,
            published_at=_T + timedelta(days=day),
            title=title,
            summary=summary,
            body=body,
        )
    return made


async def _related(client: AsyncClient, slug: str) -> list[str]:
    response = await client.get(f"/api/v1/posts/{slug}/related")
    assert response.status_code == 200, response.text
    return [item["slug"] for item in response.json()["items"]]


async def test_相关文章__相似的排在前面(client: AsyncClient, db_session: AsyncSession) -> None:
    await _make_all(db_session, "jia", "yi", "bing", "ding")

    response = await client.get("/api/v1/posts/jia/related")

    assert response.status_code == 200
    # neither the post itself nor the two it has nothing in common with
    assert response.json() == {
        "items": [{"slug": "yi", "title": "数据库索引进阶", "publishedAt": "2026-01-02T08:00:00Z"}]
    }
    assert response.headers["cache-control"] == "no-cache"
    again = await client.get(
        "/api/v1/posts/jia/related", headers={"If-None-Match": response.headers["etag"]}
    )
    assert (again.status_code, again.content) == (304, b"")


async def test_相关文章__最多3篇(client: AsyncClient, db_session: AsyncSession) -> None:
    for n in range(5):
        await make_post(
            db_session, f"p{n}", published_at=_T + timedelta(days=n), title="数据库索引"
        )

    # equally similar, so the newest come first
    assert await _related(client, "p0") == ["p4", "p3", "p2"]


async def test_相关文章__没有共同内容(client: AsyncClient, db_session: AsyncSession) -> None:
    await _make_all(db_session, "jia", "bing")
    await make_post(
        db_session, "wu", published_at=_T, title="骑车", summary="环湖路线", body="风景很好"
    )

    for slug in ("jia", "bing", "wu"):
        assert await _related(client, slug) == [], slug


async def test_相关文章的更新与缺省__只有两篇(
    client: AsyncClient, db_session: AsyncSession
) -> None:
    await _make_all(db_session, "jia", "yi")
    # neither of these makes a third published post
    await make_post(db_session, "wip", status=PostStatus.DRAFT, published_at=None)
    await make_post(db_session, "gone", status=PostStatus.UNPUBLISHED, published_at=_T)

    assert await _related(client, "jia") == []


async def test_相关文章的更新与缺省__下线后消失(
    client: AsyncClient, db_session: AsyncSession
) -> None:
    posts = await _make_all(db_session, "jia", "yi", "bing", "ding")
    assert await _related(client, "jia") == ["yi"]

    posts["yi"].status = PostStatus.UNPUBLISHED
    await db_session.commit()

    assert await _related(client, "jia") == []


async def test_相关文章的更新与缺省__更新后按新内容计算(
    client: AsyncClient, db_session: AsyncSession
) -> None:
    posts = await _make_all(db_session, "jia", "yi", "bing", "ding")
    assert await _related(client, "jia") == ["yi"]

    title, summary, body = _POSTS["yi"]
    posts["bing"].title, posts["bing"].summary, posts["bing"].body_markdown = title, summary, body
    posts["bing"].updated_at = _T + timedelta(days=9)
    await db_session.commit()

    assert await _related(client, "jia") == ["bing", "yi"]


async def test_搜索与推荐只含已发布内容__相关文章里没有草稿下线与未发布的改动(
    client: AsyncClient, db_session: AsyncSession
) -> None:
    posts = await _make_all(db_session, "jia", "yi", "bing", "ding")
    title, summary, body = _POSTS["jia"]
    await make_post(
        db_session,
        "wip",
        status=PostStatus.DRAFT,
        published_at=None,
        title=title,
        summary=summary,
        body=body,
    )
    await make_post(
        db_session,
        "gone",
        status=PostStatus.UNPUBLISHED,
        published_at=_T,
        title=title,
        summary=summary,
        body=body,
    )
    # saved, not published: readers still see the cooking post
    db_session.add(
        PostWorkingCopy(
            id=posts["bing"].id, slug="bing", title=title, summary=summary, body_markdown=body
        )
    )
    await db_session.commit()

    response = await client.get("/api/v1/posts/jia/related")

    assert [item["slug"] for item in response.json()["items"]] == ["yi"]
    assert await _related(client, "bing") == ["ding"]


async def test_相关文章__草稿下线历史地址与不合法的slug都是404(
    client: AsyncClient, db_session: AsyncSession
) -> None:
    await _make_all(db_session, "jia", "yi", "bing")
    await make_post(db_session, "ding", published_at=_T, old_slugs=("ding-old",))
    await make_post(db_session, "wip", status=PostStatus.DRAFT, published_at=None)
    await make_post(db_session, "gone", status=PostStatus.UNPUBLISHED, published_at=_T)

    for slug in ("never-existed", "wip", "gone", "ding-old", "%00", "A_B", "a" * 101):
        response = await client.get(f"/api/v1/posts/{slug}/related")

        assert response.status_code == 404, slug
        assert response.headers["content-type"].startswith("application/problem+json")
        assert response.headers["cache-control"] == "no-store"

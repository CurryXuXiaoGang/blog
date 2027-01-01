from __future__ import annotations

from datetime import UTC, datetime, timedelta

import pytest
from httpx import AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession

from app.content import repositories
from app.content.models import Post, PostStatus, PostWorkingCopy
from tests.integration.admin_client import WRITER, admin_client, build_app
from tests.integration.posts_factory import make_post, make_profile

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
        "items": [
            {
                "slug": "yi",
                "title": "数据库索引进阶",
                "publishedAt": "2026-01-02T08:00:00Z",
                "language": "zh",
            }
        ]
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


# Tags (add-post-tags): they reorder what is alike enough, and add nothing.


async def _alike(session: AsyncSession, **tags: list[str]) -> dict[str, Post]:
    """「me」 and two posts exactly as alike to it; the one of `tags` given to each."""
    made: dict[str, Post] = {}
    for day, slug in enumerate(("me", "older", "newer")):
        made[slug] = await make_post(
            session,
            slug,
            published_at=_T + timedelta(days=day),
            title="数据库索引",
            tags=tags.get(slug, []),
        )
    return made


async def test_相关文章__标签相同的排前面(client: AsyncClient, db_session: AsyncSession) -> None:
    # the match key decides, not the spelling
    await _alike(db_session, me=["FastAPI"], older=["ｆａｓｔ api"])

    assert await _related(client, "me") == ["older", "newer"]


async def test_相关文章__只有标签相同的不列(client: AsyncClient, db_session: AsyncSession) -> None:
    await _make_all(db_session, "jia", "yi")
    await make_post(
        db_session, "wu", published_at=_T, title="骑车", summary="环湖路线", tags=["示例"]
    )
    await make_post(
        db_session,
        "cook",
        published_at=_T,
        title="红烧肉",
        summary="家常做饭",
        body="五花肉焯水后小火慢炖",
        tags=["示例"],
    )

    assert await _related(client, "wu") == []


async def test_相关文章__只改标签后下一次就按新标签排(
    client: AsyncClient, db_session: AsyncSession
) -> None:
    posts = await _alike(db_session, me=["示例"])
    assert await _related(client, "me") == ["newer", "older"]

    # as publishing does when only the tags changed: updated_at is left alone
    await repositories.update_post(
        db_session, posts["older"].id, touch_updated_at=False, tags=["示例"], tag_keys=["示例"]
    )
    await db_session.commit()

    assert await _related(client, "me") == ["older", "newer"]


async def test_相关文章__草稿与未更新的标签不算(
    client: AsyncClient, db_session: AsyncSession
) -> None:
    posts = await _alike(db_session, me=["示例"])
    # saved, not published: readers still see the post without the tag
    db_session.add(
        PostWorkingCopy(id=posts["older"].id, slug="older", title="数据库索引", tags=["示例"])
    )
    await make_post(
        db_session,
        "wip",
        status=PostStatus.DRAFT,
        published_at=None,
        title="数据库索引",
        tags=["示例"],
    )

    assert await _related(client, "me") == ["newer", "older"]


async def test_相关文章__下线的不因标签相同而列(
    client: AsyncClient, db_session: AsyncSession
) -> None:
    posts = await _alike(db_session, me=["示例"], older=["示例"])
    assert await _related(client, "me") == ["older", "newer"]

    posts["older"].status = PostStatus.UNPUBLISHED
    await make_post(db_session, "third", published_at=_T, title="数据库索引")

    assert await _related(client, "me") == ["newer", "third"]


async def test_公开接口给出文章语言__只改语言更新后立即生效(
    client: AsyncClient, db_session: AsyncSession
) -> None:
    posts = await _make_all(db_session, "jia", "yi", "bing")

    async def _languages() -> list[str]:
        response = await client.get("/api/v1/posts/jia/related")
        return [item["language"] for item in response.json()["items"]]

    assert await _languages() == ["zh"]

    # as publishing does when only the language changed: updated_at is left alone
    await repositories.update_post(
        db_session, posts["yi"].id, touch_updated_at=False, language="en"
    )
    await db_session.commit()

    assert await _languages() == ["en"]


async def _two_related(session: AsyncSession, *, profile: bool = True) -> None:
    """`jia`, and `yi` by 林一, which is related to it; `bing` makes their words tell."""
    if profile:
        await make_profile(session, "linyi", "林一", user_id=WRITER)
    posts = await _make_all(session, "jia", "yi", "bing")
    posts["yi"].user_id = WRITER
    await session.commit()


_PLAIN_KEYS = {"slug", "title", "publishedAt", "language"}


async def test_搜索结果与相关文章署名__相关文章带笔名(
    reader: AsyncClient, db_session: AsyncSession
) -> None:
    await _two_related(db_session)

    response = await reader.get("/api/v1/posts/jia/related")

    [item] = response.json()["items"]
    assert item["author"] == {"name": "林一", "handle": "linyi", "departed": False}
    assert WRITER not in response.text


async def test_搜索结果与相关文章署名__归属账号没有资料(
    reader: AsyncClient, db_session: AsyncSession
) -> None:
    await _two_related(db_session, profile=False)

    [item] = (await reader.get("/api/v1/posts/jia/related")).json()["items"]

    assert set(item) == _PLAIN_KEYS


async def test_搜索结果与相关文章署名__开关关闭(
    client: AsyncClient, db_session: AsyncSession
) -> None:
    await _two_related(db_session)

    [item] = (await client.get("/api/v1/posts/jia/related")).json()["items"]

    assert set(item) == _PLAIN_KEYS


@pytest.mark.parametrize("profiles", [True, False])
async def test_匿名文章的署名__相关文章写已注销的作者(
    postgres_url: str, db_session: AsyncSession, profiles: bool
) -> None:
    posts = await _make_all(db_session, "jia", "yi", "bing")
    posts["yi"].user_id = "departed"
    await db_session.commit()
    app = build_app(postgres_url, author_profiles_enabled=profiles)

    async with admin_client(postgres_url, app=app, cookie=None, origin=None) as reader:
        [item] = (await reader.get("/api/v1/posts/jia/related")).json()["items"]

    assert item["author"] == {"name": "已注销的作者", "handle": None, "departed": True}

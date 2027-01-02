"""What every public list that joins posts to pen names shows, for each kind of owner."""

from __future__ import annotations

from datetime import UTC, datetime
from xml.etree import ElementTree

from sqlalchemy.ext.asyncio import AsyncSession

from tests.integration.admin_client import SITE, WRITER, WRITER_B, admin_client, build_app
from tests.integration.posts_factory import make_post, make_profile

_ATOM = "{http://www.w3.org/2005/Atom}"
_SITEMAP_NS = "{http://www.sitemaps.org/schemas/sitemap/0.9}"


async def test_作者公开资料__四种归属在每个公开列表里的署名(
    postgres_url: str, db_session: AsyncSession
) -> None:
    await make_profile(db_session, "curry", "站长笔名", user_id=None)
    await make_profile(db_session, "linyi", "林一", user_id=WRITER)
    body = "缓存与网页速度。" * 20  # alike enough to be related to each other
    # newest first: the owner's, a writer's, one without a profile, one kept without a name
    for day, (slug, owner) in enumerate(
        (("kept", "departed"), ("bare", WRITER_B), ("linyis", WRITER), ("owners", None)), start=1
    ):
        at = datetime(2026, 12, day, tzinfo=UTC)
        await make_post(db_session, slug, published_at=at, body=body, user_id=owner)
    newest_first = ["owners", "linyis", "bare", "kept"]
    owner_byline = {"handle": "curry", "name": "站长笔名", "departed": False}
    linyi_byline = {"handle": "linyi", "name": "林一", "departed": False}
    bylines = {
        "owners": owner_byline,
        "linyis": linyi_byline,
        "bare": None,
        "kept": {"handle": None, "name": "已注销的作者", "departed": True},
    }

    app = build_app(postgres_url, author_profiles_enabled=True)
    async with admin_client(postgres_url, app=app, cookie=None, origin=None) as client:
        listed = (await client.get("/api/v1/posts")).json()
        assert [item["slug"] for item in listed["items"]] == newest_first
        assert {item["slug"]: item["author"] for item in listed["items"]} == bylines

        for handle, slug in (("curry", "owners"), ("linyi", "linyis")):
            page = (await client.get("/api/v1/posts", params={"author": handle})).json()
            assert (page["total"], [item["slug"] for item in page["items"]]) == (1, [slug])
            one = (await client.get(f"/api/v1/authors/{handle}")).json()
            assert one["postCount"] == 1

        for slug, byline in bylines.items():
            assert (await client.get(f"/api/v1/posts/{slug}")).json()["author"] == byline

        found = (await client.get("/api/v1/search", params={"q": "缓存"})).json()
        assert found["total"] == 4
        assert {item["slug"]: item.get("author") for item in found["items"]} == bylines

        related = (await client.get("/api/v1/posts/owners/related")).json()["items"]
        assert {item["slug"]: item.get("author") for item in related} == {
            slug: byline for slug, byline in bylines.items() if slug != "owners"
        }

        authors = (await client.get("/api/v1/authors")).json()["items"]
        assert [(item["handle"], item["postCount"]) for item in authors] == [
            ("curry", 1),
            ("linyi", 1),
        ]

        feed = ElementTree.fromstring((await client.get("/api/v1/feed.xml")).content)
        assert [
            (entry.findtext(f"{_ATOM}title"), entry.findtext(f"{_ATOM}author/{_ATOM}name"))
            for entry in feed.findall(f"{_ATOM}entry")
        ] == [
            ("owners", "站长笔名"),
            ("linyis", "林一"),
            ("bare", "未署名 · Unsigned"),
            ("kept", "已注销的作者 · Former author"),
        ]

        sitemap = ElementTree.fromstring((await client.get("/api/v1/sitemap.xml")).content)
        addresses = [url.findtext(f"{_SITEMAP_NS}loc", "") for url in sitemap]
        assert [a for a in addresses if "/posts/" in a] == [
            f"{SITE}/posts/{slug}/" for slug in newest_first
        ]
        assert [a for a in addresses if "/authors/" in a] == [
            f"{SITE}/authors/curry/",
            f"{SITE}/authors/linyi/",
        ]

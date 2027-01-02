from __future__ import annotations

from datetime import UTC, datetime

import httpx
from sqlalchemy.ext.asyncio import AsyncSession

from tests.integration.admin_client import AUTHOR, WRITER
from tests.integration.posts_factory import make_post, make_profile

_BYLINE = {"handle", "name", "departed"}
_AUTHOR = {"handle", "name", "bio", "postCount"}
# one author's own address has more than an item of the list
_AUTHOR_DETAIL = _AUTHOR | {"views"}
_LINK = {"slug", "title", "language"}
_RELATED = {"slug", "title", "publishedAt", "language", "author"}
_HIT = _RELATED | {"snippet"}
_SUMMARY = _LINK | {
    "summary",
    "coverImageUrl",
    "url",
    "publishedAt",
    "updatedAt",
    "readingMinutes",
    "author",
}
# an item of the post list; the post page is a summary with more of its own
_ITEM = _SUMMARY | {"tags", "views", "likes"}
_DETAIL = _SUMMARY | {"bodyMarkdown", "previous", "next", "tags", "views", "likes"}
_BODY = "数据库索引让查询更快，缓存失效以后要重建索引。"


async def test_作者公开资料__公开接口不带账号信息_每个出口只有公开字段(
    reader: httpx.AsyncClient, db_session: AsyncSession
) -> None:
    """Guard test, passes as written: every anonymous content response has exactly these keys, so
    no account field can join them unnoticed, and none holds an account id."""
    await make_profile(db_session, "curry", "curry", user_id=None)
    await make_profile(db_session, "linyi", "林一", user_id=WRITER, bio="写工具")
    for day, (slug, owner, body) in enumerate(
        (
            ("jia", WRITER, _BODY),
            ("yi", None, _BODY),
            ("bing", WRITER, _BODY),
            ("cook", None, "先洗米，再下锅。"),
        ),
        start=1,
    ):
        at = datetime(2026, 12, day, tzinfo=UTC)
        await make_post(db_session, slug, published_at=at, user_id=owner, body=body, tags=["索引"])

    paths = (
        "/api/v1/posts",
        "/api/v1/posts?author=linyi",
        "/api/v1/posts/yi",
        "/api/v1/posts/jia/related",
        "/api/v1/search?q=索引",
        "/api/v1/authors",
        "/api/v1/authors/linyi",
        "/api/v1/authors/curry",
        "/api/v1/tags",
        "/api/v1/months",
        "/api/v1/feed.xml",
        "/api/v1/sitemap.xml",
    )
    answers = {path: await reader.get(path) for path in paths}

    for path, response in answers.items():
        assert response.status_code == 200, path
        for account in (AUTHOR, WRITER):
            assert account not in response.text, path
    listed = answers["/api/v1/posts"].json()["items"]
    own = answers["/api/v1/posts?author=linyi"].json()["items"]
    detail = answers["/api/v1/posts/yi"].json()
    related = answers["/api/v1/posts/jia/related"].json()["items"]
    hits = answers["/api/v1/search?q=索引"].json()["items"]
    authors = answers["/api/v1/authors"].json()["items"]
    singles = [
        answers["/api/v1/authors/linyi"].json(),
        answers["/api/v1/authors/curry"].json(),
    ]
    assert (len(listed), len(own), len(related), len(hits), len(authors)) == (4, 2, 2, 3, 2)
    for items, keys in ((listed + own, _ITEM), (related, _RELATED), (hits, _HIT)):
        for item in items:
            assert set(item) == keys
            assert set(item["author"]) == _BYLINE
    assert set(detail) == _DETAIL
    assert set(detail["author"]) == _BYLINE
    assert set(detail["previous"]) == set(detail["next"]) == _LINK
    # the single author's answer also says whether they can be followed, the list does not
    for author in authors[:-2]:
        assert set(author) == _AUTHOR
    for author in singles:
        assert set(author) == _AUTHOR_DETAIL | {"followable"}

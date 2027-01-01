from __future__ import annotations

import asyncio
import logging
import uuid
from collections.abc import Generator, Sequence
from datetime import UTC, datetime, timedelta
from types import ModuleType
from typing import Any

import pytest
from httpx import AsyncClient, Response
from sqlalchemy.ext.asyncio import AsyncSession

from app import main
from app.content import repositories
from app.content.models import PostStatus, PostWorkingCopy
from app.content.search import index, service
from tests.integration.admin_client import WRITER, admin_client, build_app
from tests.integration.posts_factory import make_post, make_profile
from tests.integration.test_credential_privacy import _everything_stored
from tests.service_logs import served, traces_of

_URL = "/api/v1/search"
_ADMIN = "/api/v1/admin/posts"
_T = datetime(2026, 1, 1, 8, 0, tzinfo=UTC)


async def _search(client: AsyncClient, q: str, **params: int) -> Response:
    return await client.get(_URL, params={"q": q, **params})


async def _slugs(client: AsyncClient, q: str) -> list[str]:
    response = await _search(client, q)
    assert response.status_code == 200, response.text
    body = response.json()
    slugs = [item["slug"] for item in body["items"]]
    assert body["total"] == len(slugs)
    return slugs


async def test_搜索与推荐只含已发布内容__草稿与下线文章搜不到(
    client: AsyncClient, db_session: AsyncSession
) -> None:
    await make_post(db_session, "public", published_at=_T, body="缓存")
    await make_post(db_session, "draft", status=PostStatus.DRAFT, published_at=None, body="缓存")
    await make_post(db_session, "gone", status=PostStatus.UNPUBLISHED, published_at=_T, body="缓存")
    # a draft that was never published has a working copy only
    db_session.add(PostWorkingCopy(slug="wip", title="缓存", summary="缓存", body_markdown="缓存"))
    await db_session.commit()

    assert await _slugs(client, "缓存") == ["public"]


async def test_搜索与推荐只含已发布内容__未发布的改动与下线即时生效(
    client: AsyncClient, db_session: AsyncSession
) -> None:
    post = await make_post(db_session, "a", published_at=_T, title="示例甲", body="地球")
    db_session.add(
        PostWorkingCopy(
            id=post.id, slug="a", title="示例甲 火星", summary="火星", body_markdown="火星"
        )
    )
    await db_session.commit()

    assert await _slugs(client, "火星") == []
    assert await _slugs(client, "地球") == ["a"]

    post.status = PostStatus.UNPUBLISHED
    await db_session.commit()

    assert await _slugs(client, "地球") == []


async def test_搜索与推荐只含已发布内容__发布与更新即时生效(
    client: AsyncClient, db_session: AsyncSession
) -> None:
    post = await make_post(db_session, "a", published_at=_T, body="地球")
    assert await _slugs(client, "地球") == ["a"]

    post.body_markdown = "火星"
    post.updated_at = _T + timedelta(hours=1)
    await db_session.commit()
    await make_post(db_session, "b", published_at=_T - timedelta(days=1), body="火星")

    assert await _slugs(client, "火星") == ["a", "b"]
    assert await _slugs(client, "地球") == []


async def test_搜索与推荐只含已发布内容__作者发布更新后搜到新内容(
    postgres_url: str, db_session: AsyncSession
) -> None:
    post_id = str(uuid.uuid4())
    address = f"{_ADMIN}/{post_id}"
    content = {"slug": "a", "title": "标题", "summary": "摘要", "bodyMarkdown": "地球"}

    async with admin_client(postgres_url) as client:

        async def publish(saved: Response) -> None:
            assert saved.is_success, saved.text
            version = {"version": saved.json()["version"]}
            response = await client.post(f"{address}/publish", json=version)
            assert response.status_code == 200, response.text

        await publish(await client.post(_ADMIN, json={"id": post_id, **content}))
        assert await _slugs(client, "地球") == ["a"]

        version = (await client.get(address)).json()["version"]
        edited = {**content, "bodyMarkdown": "火星", "version": version}
        saved = await client.put(address, json=edited)
        assert await _slugs(client, "火星") == []

        await publish(saved)
        assert await _slugs(client, "火星") == ["a"]
        assert await _slugs(client, "地球") == []


async def test_搜索与推荐只含已发布内容__计算时不占数据库连接(
    postgres_url: str, db_session: AsyncSession, monkeypatch: pytest.MonkeyPatch
) -> None:
    await make_post(db_session, "a", published_at=_T, body="缓存")
    app = build_app(postgres_url)
    held: list[tuple[str, int]] = []

    def watch(module: ModuleType, name: str) -> None:
        real = getattr(module, name)

        def watched(*args: object) -> Any:
            held.append((name, app.state.session_factory.kw["bind"].pool.checkedout()))
            return real(*args)

        monkeypatch.setattr(module, name, watched)

    async def idle(*_: object) -> None:
        """The purge at start takes a connection of its own, for as long as it happens to run."""

    monkeypatch.setattr(main, "run_cleanup", idle)
    watch(index, "plain_text")
    watch(service, "term_patterns")
    watch(service, "rank_related")

    async with admin_client(postgres_url, app=app, cookie=None, origin=None) as client:
        assert await _slugs(client, "缓存") == ["a"]
        assert await _slugs(client, "缓存") == ["a"]  # nothing to build this time
        assert (await client.get("/api/v1/posts/a/related")).status_code == 200

    assert held == [
        ("plain_text", 0),
        ("term_patterns", 0),
        ("term_patterns", 0),
        ("rank_related", 0),
    ]


async def test_搜索与推荐只含已发布内容__只读取变了的文章(
    client: AsyncClient, db_session: AsyncSession, monkeypatch: pytest.MonkeyPatch
) -> None:
    first = await make_post(db_session, "a", published_at=_T, body="缓存")
    second = await make_post(db_session, "b", published_at=_T, body="缓存")
    real = repositories.list_contents
    read: list[set[uuid.UUID]] = []

    async def counted(session: AsyncSession, ids: Sequence[uuid.UUID]) -> Any:
        read.append(set(ids))
        return await real(session, ids)

    monkeypatch.setattr(repositories, "list_contents", counted)

    # readers who arrive together share one build
    await asyncio.gather(*(_search(client, "缓存") for _ in range(5)))
    assert read == [{first.id, second.id}]

    second.updated_at = _T + timedelta(hours=1)
    await db_session.commit()
    await _search(client, "缓存")
    await _search(client, "缓存")
    assert read == [{first.id, second.id}, {second.id}]


async def test_搜索与推荐只含已发布内容__取内容时已下线的文章跳过(
    client: AsyncClient, db_session: AsyncSession, monkeypatch: pytest.MonkeyPatch
) -> None:
    await make_post(db_session, "a", published_at=_T, body="缓存")
    leaving = await make_post(db_session, "b", published_at=_T, body="缓存")
    real = repositories.list_contents

    async def after_unpublishing(session: AsyncSession, ids: Sequence[uuid.UUID]) -> Any:
        leaving.status = PostStatus.UNPUBLISHED
        await db_session.commit()
        return await real(session, ids)

    monkeypatch.setattr(repositories, "list_contents", after_unpublishing)

    assert await _slugs(client, "缓存") == ["a"]


async def test_结果的排序与显示__标题命中排在前面(
    client: AsyncClient, db_session: AsyncSession
) -> None:
    await make_post(
        db_session, "jia", published_at=_T + timedelta(days=1), title="甲", body="讲**缓存**失效"
    )
    await make_post(db_session, "yi", published_at=_T, title="乙的缓存", body="别的")

    response = await _search(client, "缓存")

    assert response.status_code == 200
    assert response.json() == {
        "items": [
            {
                "slug": "yi",
                "title": [{"text": "乙的", "hit": False}, {"text": "缓存", "hit": True}],
                "publishedAt": "2026-01-01T08:00:00Z",
                "language": "zh",
                "snippet": [{"text": "摘要", "hit": False}],
            },
            {
                "slug": "jia",
                "title": [{"text": "甲", "hit": False}],
                "publishedAt": "2026-01-02T08:00:00Z",
                "language": "zh",
                "snippet": [
                    {"text": "讲", "hit": False},
                    {"text": "缓存", "hit": True},
                    {"text": "失效", "hit": False},
                ],
            },
        ],
        "total": 2,
        "page": 1,
        "pageSize": 10,
    }


async def test_结果的排序与显示__权重与同分时新的在前(
    client: AsyncClient, db_session: AsyncSession
) -> None:
    posts: list[tuple[str, dict[str, Any]]] = [
        ("title", {"title": "缓存"}),  # 10
        ("all-but-title", {"summary": "缓存", "body": "缓存 缓存 缓存"}),  # 4 + 1
        ("summary", {"summary": "缓存"}),  # 4
        ("body-old", {"body": "缓存"}),  # 1
        ("body-new", {"body": "缓存"}),  # 1
    ]
    for day, (slug, fields) in enumerate(posts):
        await make_post(db_session, slug, published_at=_T + timedelta(days=day), **fields)

    assert await _slugs(client, "缓存") == [
        "title",
        "all-but-title",
        "summary",
        "body-new",
        "body-old",
    ]


async def test_结果的排序与显示__超过20篇(client: AsyncClient, db_session: AsyncSession) -> None:
    for n in range(25):
        # the same time for all, so that pages rely on a stable order
        await make_post(db_session, f"p{n}", published_at=_T, body="示例")

    first = (await _search(client, "示例", page_size=20)).json()
    second = (await _search(client, "示例", page_size=20, page=2)).json()
    beyond = (await _search(client, "示例", page=10**30)).json()

    assert (first["total"], first["page"], first["pageSize"]) == (25, 1, 20)
    assert (len(first["items"]), len(second["items"])) == (20, 5)
    assert len({item["slug"] for item in first["items"] + second["items"]}) == 25
    assert (beyond["items"], beyond["total"]) == ([], 25)
    for wrong in ({"page_size": 51}, {"page_size": 0}, {"page": 0}):
        assert (await _search(client, "示例", **wrong)).status_code == 400, wrong


async def test_结果的排序与显示__正文很长时的片段(
    client: AsyncClient, db_session: AsyncSession
) -> None:
    await make_post(db_session, "a", published_at=_T, body="字" * 3000 + "火星" + "字" * 3000)

    segments = (await _search(client, "火星")).json()["items"][0]["snippet"]

    text = "".join(segment["text"] for segment in segments)
    assert {"text": "火星", "hit": True} in segments
    assert len(text) <= 100
    assert text.startswith("…") and text.endswith("…")


async def test_结果的排序与显示__未变化时答304(
    client: AsyncClient, db_session: AsyncSession
) -> None:
    await make_post(db_session, "a", published_at=_T, body="缓存")
    first = await _search(client, "缓存")
    assert first.headers["cache-control"] == "no-cache"

    again = await client.get(
        _URL, params={"q": "缓存"}, headers={"If-None-Match": first.headers["etag"]}
    )

    assert (again.status_code, again.content) == (304, b"")


@pytest.mark.parametrize(
    ("q", "code"),
    [
        ("", "query_blank"),
        ("  ", "query_blank"),
        ("\u3000\n", "query_blank"),
        ("%%", "query_no_text"),
        ("😀", "query_no_text"),
        ("\x00", "query_no_text"),
        ("长" * 51, "query_too_long"),
    ],
)
async def test_无法搜索的输入与空结果__空白符号与超长(
    client: AsyncClient, q: str, code: str
) -> None:
    response = await _search(client, q)

    assert response.status_code == 400
    assert response.headers["content-type"].startswith("application/problem+json")
    assert response.json()["code"] == code
    assert not q.strip() or q not in response.text


async def test_无法搜索的输入与空结果__没有搜索词参数(client: AsyncClient) -> None:
    response = await client.get(_URL)

    assert (response.status_code, response.json()["code"]) == (400, "query_blank")


async def test_无法搜索的输入与空结果__能搜但没有命中(
    client: AsyncClient, db_session: AsyncSession
) -> None:
    await make_post(db_session, "a", published_at=_T, body="缓存")

    # the outer space does not count towards the 50, and one emoji is one character
    for q in (
        "长" * 50,
        f"  {'长' * 50}  ",
        "长" * 49 + "😀",
        "缓\x00存",
        "缓存😀",
        "a(b[*",
        "\\1",
    ):
        response = await _search(client, q)

        assert response.status_code == 200, q
        assert response.json() == {"items": [], "total": 0, "page": 1, "pageSize": 10}, q


async def test_限流与搜索失败__超过限流(postgres_url: str, db_session: AsyncSession) -> None:
    await make_post(db_session, "a", published_at=_T, body="缓存")
    app = build_app(postgres_url)
    now = _T
    app.state.clock = lambda: now
    async with admin_client(postgres_url, app=app, cookie=None, origin=None) as client:
        # what cannot be searched is not counted
        for q in ("", "%%", "长" * 51):
            assert (await _search(client, q)).status_code == 400
        for _ in range(60):
            assert (await _search(client, "缓存")).status_code == 200
        now = _T + timedelta(seconds=20)

        refused = await _search(client, "缓存")

        assert refused.status_code == 429
        assert refused.headers["retry-after"] == "40"
        assert refused.json()["code"] == "search_busy"
        assert refused.json()["retryAfterSeconds"] == 40
        # reading is not affected
        assert (await client.get("/api/v1/posts/a")).status_code == 200

        now = _T + timedelta(seconds=60)
        assert (await _search(client, "缓存")).status_code == 200


@pytest.fixture
def _restore_log_level() -> Generator[None]:
    level = logging.getLogger().level
    yield
    logging.getLogger().setLevel(level)


@pytest.mark.usefixtures("_restore_log_level")
async def test_搜索词不进服务日志__正常搜索(
    postgres_url: str,
    db_session: AsyncSession,
    capsys: pytest.CaptureFixture[str],
    caplog: pytest.LogCaptureFixture,
) -> None:
    word = "绝密词甲"
    await make_post(db_session, "a", published_at=_T, body="缓存")
    app = build_app(postgres_url, log_level="DEBUG")

    async with served(app) as client:
        found = await _search(client, word)
        too_long = await _search(client, word * 20)
        bad_page = await _search(client, word, page=0)
        for _ in range(60):
            refused = await _search(client, word)

    statuses = [r.status_code for r in (found, too_long, bad_page, refused)]
    assert statuses == [200, 400, 400, 429]
    captured = capsys.readouterr()
    logged = captured.out + captured.err + caplog.text
    # the access log is there, and holds the path alone
    for status in (200, 400, 429):
        assert f'"GET {_URL} HTTP/1.1" {status}' in caplog.text
    assert "uvicorn.access" in captured.out
    assert traces_of(word, logged) == []
    assert traces_of(word, await _everything_stored(db_session)) == []


async def test_公开接口给出文章语言__只改语言更新后立即生效(
    client: AsyncClient, db_session: AsyncSession
) -> None:
    post = await make_post(db_session, "a", published_at=_T, body="缓存")
    assert [hit["language"] for hit in (await _search(client, "缓存")).json()["items"]] == ["zh"]

    # as publishing does when only the language changed: updated_at is left alone
    await repositories.update_post(db_session, post.id, touch_updated_at=False, language="en")
    await db_session.commit()

    assert [hit["language"] for hit in (await _search(client, "缓存")).json()["items"]] == ["en"]


_LINYI = {"name": "林一", "handle": "linyi", "departed": False}


async def _written(session: AsyncSession) -> None:
    """One post by 林一, who has a profile."""
    await make_profile(session, "linyi", "林一", user_id=WRITER)
    await make_post(session, "a", published_at=_T, title="FastAPI 入门", user_id=WRITER)


async def test_搜索结果与相关文章署名__结果带笔名(
    reader: AsyncClient, db_session: AsyncSession
) -> None:
    await _written(db_session)

    response = await _search(reader, "FastAPI")

    assert [item["author"] for item in response.json()["items"]] == [_LINYI]
    assert WRITER not in response.text


async def test_搜索结果与相关文章署名__搜笔名不命中(
    reader: AsyncClient, db_session: AsyncSession
) -> None:
    await _written(db_session)

    assert await _slugs(reader, "林一") == []


async def test_搜索结果与相关文章署名__改笔名后(
    reader: AsyncClient, db_session: AsyncSession
) -> None:
    await _written(db_session)
    first = await _search(reader, "FastAPI")

    # the post itself is untouched, so its text stays cached
    await make_profile(db_session, "linyi", "林二", user_id=WRITER)
    again = await _search(reader, "FastAPI")

    assert [item["author"]["name"] for item in first.json()["items"]] == ["林一"]
    assert [item["author"]["name"] for item in again.json()["items"]] == ["林二"]
    assert again.headers["etag"] != first.headers["etag"]


async def test_搜索结果与相关文章署名__归属账号没有资料(
    reader: AsyncClient, db_session: AsyncSession
) -> None:
    await make_post(db_session, "a", published_at=_T, title="FastAPI 入门", user_id=WRITER)

    [item] = (await _search(reader, "FastAPI")).json()["items"]

    assert set(item) == {"slug", "title", "publishedAt", "snippet", "language"}
    assert item["slug"] == "a"


async def test_搜索结果与相关文章署名__开关关闭(
    client: AsyncClient, db_session: AsyncSession
) -> None:
    await _written(db_session)

    [item] = (await _search(client, "FastAPI")).json()["items"]

    assert set(item) == {"slug", "title", "publishedAt", "snippet", "language"}


async def test_搜索结果与相关文章署名__站长的文章(
    reader: AsyncClient, db_session: AsyncSession
) -> None:
    await make_profile(db_session, "curry", "curry", user_id=None)
    for slug in ("a", "b", "c"):
        await make_post(db_session, slug, published_at=_T, title="FastAPI 缓存", body="缓存失效")
    owner = {"name": "curry", "handle": "curry", "departed": False}

    found = (await _search(reader, "FastAPI")).json()["items"]
    related = (await reader.get("/api/v1/posts/a/related")).json()["items"]

    assert [item["author"] for item in found] == [owner] * 3
    assert [item["author"] for item in related] == [owner] * 2


@pytest.mark.parametrize("profiles", [True, False])
async def test_匿名文章的署名__搜索结果写已注销的作者(
    postgres_url: str, db_session: AsyncSession, profiles: bool
) -> None:
    await make_post(db_session, "a", published_at=_T, title="FastAPI 入门", user_id="departed")
    app = build_app(postgres_url, author_profiles_enabled=profiles)

    async with admin_client(postgres_url, app=app, cookie=None, origin=None) as reader:
        [item] = (await _search(reader, "FastAPI")).json()["items"]

    assert item["author"] == {"name": "已注销的作者", "handle": None, "departed": True}

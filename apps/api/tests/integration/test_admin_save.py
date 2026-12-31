"""The author saves a post: only the working copy changes, and a stale write never wins."""

from __future__ import annotations

import asyncio
import json
import uuid
from datetime import UTC, datetime, timedelta

import httpx
import pytest
from sqlalchemy import func, select, text
from sqlalchemy.ext.asyncio import AsyncSession

from app.content.models import PostWorkingCopy
from app.core.auth import TokenVerifier
from tests.auth_keys import ISSUER, jwks
from tests.integration.admin_client import JWK, admin_client, build_app
from tests.integration.posts_factory import make_post

_POSTS = "/api/v1/admin/posts"
_PUBLIC = "/api/v1/posts"
_T0 = datetime(2026, 1, 1, tzinfo=UTC)
_CONTENT = {"slug": "hello", "title": "标题", "summary": "摘要", "bodyMarkdown": "正文"}
_BAD_CHARACTERS = {"NUL": "\x00", "孤立代理项": "\ud800"}


async def _make_draft(session: AsyncSession, *, version: int = 3, **columns: object) -> uuid.UUID:
    values: dict[str, object] = {
        "slug": "hello",
        "title": "标题",
        "summary": "摘要",
        "body_markdown": "正文",
        "created_at": _T0,
        "updated_at": _T0,
    }
    copy = PostWorkingCopy(version=version, **(values | columns))
    session.add(copy)
    await session.commit()
    return copy.id


async def _stored(session: AsyncSession, post_id: uuid.UUID) -> tuple[dict[str, str], int]:
    """What the database holds now, in the request body's shape, and its version."""
    copy = await session.get_one(PostWorkingCopy, post_id, populate_existing=True)
    content = {
        "slug": copy.slug,
        "title": copy.title,
        "summary": copy.summary,
        "bodyMarkdown": copy.body_markdown,
    }
    return content, copy.version


async def _send(
    client: httpx.AsyncClient, method: str, url: str, payload: dict[str, object]
) -> httpx.Response:
    # escaped JSON, the only way a lone surrogate can reach the server
    return await client.request(
        method, url, content=json.dumps(payload), headers={"Content-Type": "application/json"}
    )


def _assert_problem(response: httpx.Response, status: int, code: str) -> None:
    assert response.status_code == status, response.text
    assert response.headers["content-type"].startswith("application/problem+json")
    assert response.headers["cache-control"] == "private, no-store"
    assert response.json()["code"] == code


def _errors(response: httpx.Response) -> list[tuple[str, str]]:
    _assert_problem(response, 400, "validation_failed")
    errors = response.json()["errors"]
    assert all(any("\u4e00" <= c <= "\u9fff" for c in e["message"]) for e in errors), errors
    return [(e["field"], e["code"]) for e in errors]


async def test_保存只改工作稿__改已发布文章后读者看不到_改回线上内容(
    postgres_url: str, db_session: AsyncSession
) -> None:
    post = await make_post(
        db_session, "old-address", published_at=_T0, title="旧", summary="摘要", body="正文"
    )
    db_session.add(
        PostWorkingCopy(
            id=post.id, slug="old-address", title="旧", summary="摘要", body_markdown="正文"
        )
    )
    await db_session.commit()
    live = {"slug": "old-address", "title": "旧", "summary": "摘要", "bodyMarkdown": "正文"}
    edited = live | {"slug": "new-address", "title": "新"}

    async with admin_client(postgres_url) as client:
        url = f"{_POSTS}/{post.id}"
        before = (await client.get(f"{_PUBLIC}/old-address")).json()
        listed_before = (await client.get(_PUBLIC)).json()
        saved = await client.put(url, json={"version": 1, **edited})
        read = await client.get(url)
        public = await client.get(f"{_PUBLIC}/old-address")
        listed = await client.get(_PUBLIC)
        new_address = await client.get(f"{_PUBLIC}/new-address")
        reverted = await client.put(url, json={"version": 2, **live})

    assert saved.status_code == 200, saved.text
    assert read.json() == saved.json()
    body = saved.json()
    assert (body["title"], body["slug"], body["version"]) == ("新", "new-address", 2)
    assert (body["status"], body["publicSlug"]) == ("published", "old-address")
    assert body["hasUnpublishedChanges"] is True
    assert datetime.fromisoformat(body["publishedAt"]) == _T0
    assert datetime.fromisoformat(body["publicUpdatedAt"]) == _T0
    assert datetime.fromisoformat(body["savedAt"]) > datetime.fromisoformat(body["createdAt"])
    assert (before["title"], public.status_code, public.json()) == ("旧", 200, before)
    assert listed.json() == listed_before
    assert new_address.status_code == 404
    assert reverted.status_code == 200, reverted.text
    assert (reverted.json()["version"], reverted.json()["hasUnpublishedChanges"]) == (3, False)


async def test_版本冲突不覆盖__两台设备先后保存(
    postgres_url: str, db_session: AsyncSession
) -> None:
    post_id = await _make_draft(db_session)
    computer = _CONTENT | {"title": "电脑"}

    async with admin_client(postgres_url) as client:
        url = f"{_POSTS}/{post_id}"
        first = await client.put(url, json={"version": 3, **computer})
        second = await client.put(url, json={"version": 3, **_CONTENT, "title": "手机"})

    assert first.status_code == 200, first.text
    _assert_problem(second, 409, "version_conflict")
    assert second.json()["current"] == {
        "version": 4,
        "savedAt": first.json()["savedAt"],
        "status": "draft",
    }
    assert await _stored(db_session, post_id) == (computer, 4)


async def test_版本冲突不覆盖__两台设备同时保存只有一个成功(
    postgres_url: str, db_session: AsyncSession
) -> None:
    post_id = await _make_draft(db_session)
    payloads = [{"version": 3, **_CONTENT, "title": title} for title in ("电脑", "手机")]
    # plain reads pass this lock while row locks and updates queue behind it or behind each other,
    # so both requests are under way before either can write
    await db_session.execute(text("LOCK TABLE post_working_copies IN SHARE MODE"))
    waiting = text("SELECT count(*) FROM pg_locks WHERE NOT granted")

    async with admin_client(postgres_url) as client:
        requests = [
            asyncio.create_task(client.put(f"{_POSTS}/{post_id}", json=payload))
            for payload in payloads
        ]
        for _ in range(1000):  # about ten seconds
            if (await db_session.execute(waiting)).scalar_one() == 2:
                break
            await asyncio.sleep(0.01)
        else:
            pytest.fail("the two requests never waited to save together")
        await db_session.commit()
        responses = await asyncio.gather(*requests)

    assert sorted(r.status_code for r in responses) == [200, 409], [r.text for r in responses]
    winner = next(r for r in responses if r.status_code == 200)
    content, version = await _stored(db_session, post_id)
    assert (content["title"], version) == (winner.json()["title"], 4)


async def test_版本冲突不覆盖__响应丢失后重发同样内容(
    postgres_url: str, db_session: AsyncSession
) -> None:
    post_id = await _make_draft(db_session)
    payload = {"version": 3, **_CONTENT, "bodyMarkdown": "新正文"}

    async with admin_client(postgres_url) as client:
        first = await client.put(f"{_POSTS}/{post_id}", json=payload)
        again = await client.put(f"{_POSTS}/{post_id}", json=payload)

    assert (first.status_code, again.status_code) == (200, 200), again.text
    assert again.json() == first.json()
    assert again.json()["version"] == 4


async def test_版本冲突不覆盖__响应丢失后继续输入再用旧版本保存(
    postgres_url: str, db_session: AsyncSession
) -> None:
    post_id = await _make_draft(db_session)
    sent = _CONTENT | {"bodyMarkdown": "正文一"}

    async with admin_client(postgres_url) as client:
        await client.put(f"{_POSTS}/{post_id}", json={"version": 3, **sent})
        stale = await client.put(
            f"{_POSTS}/{post_id}", json={"version": 3, **sent, "bodyMarkdown": "正文一二"}
        )

    _assert_problem(stale, 409, "version_conflict")
    assert stale.json()["current"]["version"] == 4
    assert await _stored(db_session, post_id) == (sent, 4)


@pytest.mark.parametrize("field", list(_CONTENT) + ["version"])
async def test_版本冲突不覆盖__保存须带版本号与全部字段(
    postgres_url: str, db_session: AsyncSession, field: str
) -> None:
    post_id = await _make_draft(db_session)
    payload: dict[str, object] = {"version": 3, **_CONTENT, "title": "改过"}
    del payload[field]

    async with admin_client(postgres_url) as client:
        response = await client.put(f"{_POSTS}/{post_id}", json=payload)

    assert _errors(response) == [(field, "required")]
    assert await _stored(db_session, post_id) == (_CONTENT, 3)


async def test_删除草稿__删除后的迟到保存与不存在的编号(
    postgres_url: str, db_session: AsyncSession
) -> None:
    empty = dict.fromkeys(_CONTENT, "")
    post_id = await _make_draft(
        db_session, slug="", title="", summary="", body_markdown="", deleted_at=_T0
    )

    async with admin_client(postgres_url) as client:
        # identical to what a deleted draft stores, so it must not count as "nothing to do"
        late = await client.put(f"{_POSTS}/{post_id}", json={"version": 3, **empty})
        unknown = await client.put(f"{_POSTS}/{uuid.uuid4()}", json={"version": 1, **empty})

    _assert_problem(late, 404, "not_found")
    _assert_problem(unknown, 404, "not_found")
    assert await db_session.scalar(select(func.count()).select_from(PostWorkingCopy)) == 1
    copy = await db_session.get_one(PostWorkingCopy, post_id)
    assert (copy.version, copy.updated_at, copy.deleted_at) == (3, _T0, _T0)


async def test_写请求只接受本站来源__保存也要本站来源与作者身份(
    postgres_url: str, db_session: AsyncSession
) -> None:
    post_id = await _make_draft(db_session)
    payload = {"version": 3, **_CONTENT, "title": "改过"}

    async with admin_client(postgres_url, origin="https://curryxu.com") as client:
        foreign = await client.put(f"{_POSTS}/{post_id}", json=payload)
    async with admin_client(postgres_url, cookie=None) as client:
        anonymous = await client.put(f"{_POSTS}/{post_id}", json=payload)

    _assert_problem(foreign, 403, "origin_not_allowed")
    _assert_problem(anonymous, 401, "unauthenticated")
    assert await _stored(db_session, post_id) == (_CONTENT, 3)


async def test_字段限制与错误定位__保存超长字段(
    postgres_url: str, db_session: AsyncSession
) -> None:
    post_id = await _make_draft(db_session)
    payload = {"version": 3, **_CONTENT, "title": "题" * 121, "bodyMarkdown": "字" * 100001}

    async with admin_client(postgres_url) as client:
        response = await client.put(f"{_POSTS}/{post_id}", json=payload)

    assert _errors(response) == [("title", "too_long"), ("bodyMarkdown", "too_long")]
    assert "题题" not in response.text
    assert "字字" not in response.text
    assert await _stored(db_session, post_id) == (_CONTENT, 3)


@pytest.mark.parametrize("method", ["POST", "PUT"])
@pytest.mark.parametrize(
    ("field", "character", "limit"),
    [
        ("title", "题", 120),
        ("title", "\U0001f600", 120),  # an emoji is one code point, two UTF-16 units
        ("summary", "要", 300),
        ("slug", "a", 200),
        ("bodyMarkdown", "字", 100000),
    ],
    ids=["标题", "标题表情", "摘要", "地址", "正文"],
)
async def test_字段限制与错误定位__边界值按码点计(
    postgres_url: str,
    db_session: AsyncSession,
    method: str,
    field: str,
    character: str,
    limit: int,
) -> None:
    post_id = await _make_draft(db_session) if method == "PUT" else uuid.uuid4()
    url = f"{_POSTS}/{post_id}" if method == "PUT" else _POSTS
    key: dict[str, object] = {"version": 3} if method == "PUT" else {"id": str(post_id)}

    async with admin_client(postgres_url) as client:
        over = await _send(client, method, url, key | _CONTENT | {field: character * (limit + 1)})
        exact = await _send(client, method, url, key | _CONTENT | {field: character * limit})

    assert _errors(over) == [(field, "too_long")]
    assert exact.status_code == (200 if method == "PUT" else 201), exact.text
    assert exact.json()[field] == character * limit
    # the refused request wrote nothing, so the accepted one is the first write
    assert exact.json()["version"] == (4 if method == "PUT" else 1)


@pytest.mark.parametrize("method", ["POST", "PUT"])
@pytest.mark.parametrize(
    ("field", "character"),
    [
        pytest.param(field, character, id=f"{field}-{name}")
        for field in _CONTENT
        for name, character in _BAD_CHARACTERS.items()
    ]
    + [
        pytest.param("title", "\n", id="title-换行"),
        pytest.param("title", "\u2028", id="title-行分隔符"),
        pytest.param("summary", "\t", id="summary-制表符"),
        pytest.param("summary", "\r", id="summary-回车"),
        pytest.param("slug", "\n", id="slug-换行"),
    ],
)
async def test_字段限制与错误定位__不允许的字符(
    postgres_url: str, db_session: AsyncSession, method: str, field: str, character: str
) -> None:
    post_id = await _make_draft(db_session) if method == "PUT" else uuid.uuid4()
    url = f"{_POSTS}/{post_id}" if method == "PUT" else _POSTS
    key: dict[str, object] = {"version": 3} if method == "PUT" else {"id": str(post_id)}

    async with admin_client(postgres_url) as client:
        response = await _send(client, method, url, key | _CONTENT | {field: f"前{character}后"})

    assert _errors(response) == [(field, "invalid_format")]
    if method == "PUT":
        assert await _stored(db_session, post_id) == (_CONTENT, 3)
    else:
        assert await db_session.get(PostWorkingCopy, post_id) is None


async def test_字段限制与错误定位__正文含换行与制表符通过(
    postgres_url: str, db_session: AsyncSession
) -> None:
    post_id = await _make_draft(db_session)
    body = "    code\n\tindented\r\n结尾\n"

    async with admin_client(postgres_url) as client:
        response = await client.put(
            f"{_POSTS}/{post_id}", json={"version": 3, **_CONTENT, "bodyMarkdown": body}
        )

    assert response.status_code == 200, response.text
    assert await _stored(db_session, post_id) == (_CONTENT | {"bodyMarkdown": body}, 4)


@pytest.mark.parametrize("method", ["POST", "PUT"])
async def test_字段限制与错误定位__正文的控制字符逐字保存并公开(
    postgres_url: str, db_session: AsyncSession, method: str
) -> None:
    post_id = await _make_draft(db_session) if method == "PUT" else uuid.uuid4()
    url = f"{_POSTS}/{post_id}" if method == "PUT" else _POSTS
    key: dict[str, object] = {"version": 3} if method == "PUT" else {"id": str(post_id)}
    # every C0 but NUL, DEL and every C1: what a paste can carry along without being seen
    controls = "".join(map(chr, [*range(0x01, 0x20), *range(0x7F, 0xA0)]))
    body = f"前{controls}后\n\n```\n{controls}\n```\n"

    async with admin_client(postgres_url) as client:
        saved = await _send(client, method, url, key | _CONTENT | {"bodyMarkdown": body})
        assert saved.status_code == (200 if method == "PUT" else 201), saved.text
        version = saved.json()["version"]
        published = await client.post(f"{_POSTS}/{post_id}/publish", json={"version": version})
        public = await client.get(f"{_PUBLIC}/hello")

    assert saved.json()["bodyMarkdown"] == body
    assert published.status_code == 200, published.text
    assert public.json()["bodyMarkdown"] == body


async def test_版本冲突不覆盖__冲突时带当前状态(
    postgres_url: str, db_session: AsyncSession
) -> None:
    post = await make_post(db_session, "live", status="unpublished", published_at=_T0)
    db_session.add(PostWorkingCopy(id=post.id, version=5, updated_at=_T0 + timedelta(days=1)))
    await db_session.commit()

    async with admin_client(postgres_url) as client:
        response = await client.put(f"{_POSTS}/{post.id}", json={"version": 4, **_CONTENT})

    _assert_problem(response, 409, "version_conflict")
    current = response.json()["current"]
    assert datetime.fromisoformat(current.pop("savedAt")) == _T0 + timedelta(days=1)
    assert current == {"version": 5, "status": "unpublished"}


def _keys_timeout(_: httpx.Request) -> httpx.Response:
    raise httpx.ConnectTimeout("timed out")


async def test_身份服务不可用时拒绝__取不到公钥(
    postgres_url: str, db_session: AsyncSession
) -> None:
    post_id = await _make_draft(db_session)
    app = build_app(postgres_url)  # just started, so no key is cached

    async with (
        admin_client(postgres_url, app=app) as client,
        httpx.AsyncClient(transport=httpx.MockTransport(_keys_timeout)) as keys,
    ):
        app.state.token_verifier.http = keys
        response = await client.put(
            f"{_POSTS}/{post_id}", json={"version": 3, **_CONTENT, "title": "改过"}
        )
        public = await client.get(_PUBLIC)

    _assert_problem(response, 503, "auth_unavailable")
    assert await _stored(db_session, post_id) == (_CONTENT, 3)
    assert public.status_code == 200


async def test_身份服务不可用时拒绝__恢复后可重试(
    postgres_url: str, db_session: AsyncSession
) -> None:
    post_id = await _make_draft(db_session)
    app = build_app(postgres_url)
    edited = _CONTENT | {"title": "改过"}
    now = 1000.0
    reachable = False

    def endpoint(request: httpx.Request) -> httpx.Response:
        return httpx.Response(200, json=jwks(JWK)) if reachable else _keys_timeout(request)

    async with (
        admin_client(postgres_url, app=app) as client,
        httpx.AsyncClient(transport=httpx.MockTransport(endpoint)) as keys,
    ):
        # the app's own verifier, but on a clock the test moves
        app.state.token_verifier = TokenVerifier(ISSUER, keys, lambda: now)
        url = f"{_POSTS}/{post_id}"
        refused = await client.put(url, json={"version": 3, **edited})
        reachable = True
        now += 30
        retried = await client.put(url, json={"version": 3, **edited})

    _assert_problem(refused, 503, "auth_unavailable")
    assert retried.status_code == 200, retried.text
    assert await _stored(db_session, post_id) == (edited, 4)


# Tags: part of what the author edits (add-post-tags D3, D7).


async def _stored_tags(session: AsyncSession, post_id: uuid.UUID) -> list[str]:
    copy = await session.get_one(PostWorkingCopy, post_id, populate_existing=True)
    return list(copy.tags)


@pytest.mark.parametrize("method", ["POST", "PUT"])
@pytest.mark.parametrize(
    ("tags", "code"),
    [
        (list("一二三四五六"), "too_many"),
        (["字" * 31], "too_long"),
        (["a" + " " * 150], "too_long"),
        (["好", "两\n行"], "invalid_format"),
        (["\x00"], "invalid_format"),
        (["\ud800"], "invalid_format"),
    ],
    ids=["6 个", "31 码点", "原文超 150 码点", "换行", "NUL", "孤立代理项"],
)
async def test_标签的限制__超限(
    postgres_url: str,
    db_session: AsyncSession,
    method: str,
    tags: list[str],
    code: str,
) -> None:
    post_id = await _make_draft(db_session, tags=["原有"]) if method == "PUT" else uuid.uuid4()
    url = f"{_POSTS}/{post_id}" if method == "PUT" else _POSTS
    key: dict[str, object] = {"version": 3} if method == "PUT" else {"id": str(post_id)}

    async with admin_client(postgres_url) as client:
        response = await _send(client, method, url, key | _CONTENT | {"tags": tags})

    assert _errors(response) == [("tags", code)]
    if code == "too_many":
        assert response.json()["errors"][0]["message"] == "最多 5 个标签"
    if method == "PUT":
        assert await _stored(db_session, post_id) == (_CONTENT, 3)
        assert await _stored_tags(db_session, post_id) == ["原有"]
    else:
        assert await db_session.scalar(select(func.count()).select_from(PostWorkingCopy)) == 0


@pytest.mark.parametrize(
    "tags",
    [
        ["字" * 30, "\U0001f600" * 30],
        ["  " + "字" * 30 + "  "],
        ["a" + " " * 149],
        list("一二三四五"),
    ],
    ids=["30 个汉字与 30 个表情", "首尾空白不算", "原文 150 码点", "5 个"],
)
async def test_标签的限制__边界内原样保存(
    postgres_url: str, db_session: AsyncSession, tags: list[str]
) -> None:
    post_id = await _make_draft(db_session)

    async with admin_client(postgres_url) as client:
        saved = await client.put(
            f"{_POSTS}/{post_id}", json={"version": 3, **_CONTENT, "tags": tags}
        )
        read = await client.get(f"{_POSTS}/{post_id}")

    assert saved.status_code == 200, saved.text
    assert saved.json()["tags"] == read.json()["tags"] == tags
    assert await _stored_tags(db_session, post_id) == tags


async def test_标签的限制__旧页面保存不清掉标签(
    postgres_url: str, db_session: AsyncSession
) -> None:
    post_id = await _make_draft(db_session, tags=["示例"])
    payload = {"version": 3, **_CONTENT, "title": "改过"}

    async with admin_client(postgres_url) as client:
        saved = await client.put(f"{_POSTS}/{post_id}", json=payload)
        again = await client.put(f"{_POSTS}/{post_id}", json=payload)

    assert (saved.status_code, again.status_code) == (200, 200), again.text
    assert (saved.json()["tags"], again.json()["version"]) == (["示例"], 4)
    assert await _stored_tags(db_session, post_id) == ["示例"]


async def test_标签随发布生效__只改标签也涨版本_重发不再涨(
    postgres_url: str, db_session: AsyncSession
) -> None:
    post_id = await _make_draft(db_session)
    payload = {"version": 3, **_CONTENT, "tags": ["新"]}

    async with admin_client(postgres_url) as client:
        url = f"{_POSTS}/{post_id}"
        saved = await client.put(url, json=payload)
        again = await client.put(url, json=payload)
        stale = await client.put(url, json=payload | {"tags": ["另一台"]})

    assert (saved.status_code, again.status_code) == (200, 200), again.text
    assert (saved.json()["version"], again.json()["version"]) == (4, 4)
    _assert_problem(stale, 409, "version_conflict")
    assert await _stored_tags(db_session, post_id) == ["新"]


async def test_语言参与自动保存与冲突处理__只改语言也递增版本号并会冲突(
    postgres_url: str, db_session: AsyncSession
) -> None:
    post_id = await _make_draft(db_session)

    async with admin_client(postgres_url) as client:
        url = f"{_POSTS}/{post_id}"
        saved = await client.put(url, json={"version": 3, **_CONTENT, "language": "en"})
        stale = await client.put(url, json={"version": 3, **_CONTENT, "title": "乙改的"})

    assert saved.status_code == 200, saved.text
    assert (saved.json()["language"], saved.json()["version"]) == ("en", 4)
    _assert_problem(stale, 409, "version_conflict")
    assert await _stored(db_session, post_id) == (_CONTENT, 4)


async def test_语言参与自动保存与冲突处理__不带语言的保存(
    postgres_url: str, db_session: AsyncSession
) -> None:
    post_id = await _make_draft(db_session, language="en")

    async with admin_client(postgres_url) as client:
        response = await client.put(
            f"{_POSTS}/{post_id}", json={"version": 3, **_CONTENT, "title": "新标题"}
        )

    assert response.status_code == 200, response.text
    assert (response.json()["language"], response.json()["version"]) == ("en", 4)


async def test_上线期间新旧版本混用仍能写作__旧页面配新后端(
    postgres_url: str, db_session: AsyncSession
) -> None:
    post_id = await _make_draft(db_session, language="en", tags=["示例"])
    # what the page from before this change sends: everything it knows, tags included
    old_page = {"version": 3, **_CONTENT, "tags": ["示例"], "bodyMarkdown": "新正文"}

    async with admin_client(postgres_url) as client:
        response = await client.put(f"{_POSTS}/{post_id}", json=old_page)

    assert response.status_code == 200, response.text
    copy = await db_session.get_one(PostWorkingCopy, post_id, populate_existing=True)
    assert (copy.body_markdown, copy.language) == ("新正文", "en")


@pytest.mark.parametrize("method", ["POST", "PUT"])
async def test_语言参与自动保存与冲突处理__不合法的值(
    postgres_url: str, db_session: AsyncSession, method: str
) -> None:
    post_id = await _make_draft(db_session) if method == "PUT" else uuid.uuid4()
    url = f"{_POSTS}/{post_id}" if method == "PUT" else _POSTS
    key: dict[str, object] = {"version": 3} if method == "PUT" else {"id": str(post_id)}

    async with admin_client(postgres_url) as client:
        response = await _send(client, method, url, key | _CONTENT | {"language": "fr"})

    assert _errors(response) == [("language", "invalid_format")]
    if method == "PUT":
        assert await _stored(db_session, post_id) == (_CONTENT, 3)
        copy = await db_session.get_one(PostWorkingCopy, post_id, populate_existing=True)
        assert copy.language == "zh"
    else:
        assert await db_session.get(PostWorkingCopy, post_id) is None

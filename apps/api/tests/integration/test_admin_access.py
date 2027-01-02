"""Who the authoring API serves, and what a refusal or a failure looks like."""

from __future__ import annotations

import re
import time
import uuid
from datetime import UTC, datetime, timedelta
from typing import Annotated, Any

import httpx
import pytest
from fastapi import APIRouter, Depends, FastAPI, Request
from fastapi.routing import iter_route_contexts
from pydantic import ConfigDict, Field
from sqlalchemy import delete, select
from sqlalchemy.exc import OperationalError
from sqlalchemy.ext.asyncio import AsyncSession

from app.content.admin_router import admin_router
from app.content.models import PostWorkingCopy
from app.core import admin
from app.core.quota import KeyedWindowCounter
from app.core.readers.models import DeletedAccount
from app.core.schemas import CamelModel
from app.core.writers import AuthorAccount, WriterRecord, find_writer
from tests.integration.admin_client import (
    AUTHOR,
    SITE,
    STRANGER,
    WRITER,
    WRITER_B,
    add_writer,
    admin_client,
    build_app,
    same_app_client,
    token,
)

_POSTS = "/api/v1/admin/posts"
_PROBE = "/api/v1/admin/probe"
_REVIEWS = "/api/v1/admin/reviews"
_PROFILE_REVIEWS = "/api/v1/admin/profile-reviews"
_SITE = "/api/v1/admin/site"
_NO_STORE = "private, no-store"
_LIMIT = 1024 * 1024


class _Body(CamelModel):
    model_config = ConfigDict(extra="forbid")

    title: Annotated[str, Field(max_length=3)]
    body_markdown: str
    version: int


def _probe_app(postgres_url: str) -> FastAPI:
    """The real app plus routes guarded exactly like the authoring ones, with inputs to reject."""
    app = build_app(postgres_url)
    probe = APIRouter(
        prefix=_PROBE,
        route_class=admin_router.route_class,
        dependencies=admin_router.dependencies,
    )

    @probe.post("")
    async def _probe_body(body: _Body) -> None:
        return None

    @probe.get("/boom")
    async def _probe_boom() -> None:
        raise RuntimeError("boom")

    @probe.get("/{post_id}")
    async def _probe_path(post_id: uuid.UUID) -> None:
        return None

    app.include_router(probe)
    return app


def _assert_refused(response: httpx.Response, status: int, code: str) -> None:
    assert response.status_code == status, response.text
    assert response.headers["content-type"].startswith("application/problem+json")
    assert response.json()["code"] == code
    assert response.headers["cache-control"] == _NO_STORE
    assert "access-control-allow-origin" not in response.headers


async def test_写作接口只对作者开放__作者通过两步验证(postgres_url: str) -> None:
    async with admin_client(postgres_url) as client:
        response = await client.get(_POSTS)

    assert response.status_code == 200
    assert response.json() == {"items": [], "page": 1, "pageSize": 10, "total": 0}


@pytest.mark.parametrize(
    "headers",
    [
        {},
        {"Cookie": f"cx_access={token(exp=int(time.time()) - 60)}"},
        {"Cookie": "cx_access=not-a-token"},
        {"Authorization": f"Bearer {token()}"},
    ],
    ids=["不带cx_access", "过期令牌", "无法解析", "只用Authorization"],
)
async def test_写作接口只对作者开放__未登录或令牌无效(
    postgres_url: str, headers: dict[str, str]
) -> None:
    async with admin_client(postgres_url, cookie=None) as client:
        response = await client.get(_POSTS, headers=headers)

    _assert_refused(response, 401, "unauthenticated")


@pytest.mark.parametrize(
    ("mfa", "sub", "code"),
    [
        (False, AUTHOR, "mfa_required"),
        (True, STRANGER, "not_author"),
        (True, "账号-non-ascii", "not_author"),
    ],
    ids=["作者未过两步验证", "非作者", "非ASCII账号"],
)
async def test_写作接口只对作者开放__已登录但无权(
    postgres_url: str, mfa: bool, sub: str, code: str
) -> None:
    async with admin_client(postgres_url, mfa=mfa, sub=sub) as client:
        response = await client.get(_POSTS)

    _assert_refused(response, 403, code)
    assert AUTHOR not in response.text
    assert sub not in response.text


@pytest.mark.parametrize(
    ("cookie", "status"),
    [(None, 401), (token(sub=STRANGER), 403)],
    ids=["未登录", "非作者"],
)
async def test_写作接口只对作者开放__拒绝时不泄露内容是否存在(
    postgres_url: str, db_session: AsyncSession, cookie: str | None, status: int
) -> None:
    draft = PostWorkingCopy(title="草稿 P")
    db_session.add(draft)
    await db_session.commit()

    async with admin_client(postgres_url, cookie=cookie) as client:
        existing = await client.get(f"{_POSTS}/{draft.id}")
        missing = await client.get(f"{_POSTS}/{uuid.uuid4()}")
    async with admin_client(postgres_url) as author:
        real = await author.get(f"{_POSTS}/{draft.id}")

    # there is something to leak: the author reads it
    assert real.status_code == 200 and real.json()["title"] == "草稿 P"
    assert (existing.status_code, missing.status_code) == (status, status)
    assert existing.content == missing.content


async def test_作者配置缺失时一律拒绝__未配置时通过两步验证的账号被拒(postgres_url: str) -> None:
    async with admin_client(postgres_url, author=None) as client:
        refused = await client.get(_POSTS)
        written = await client.post(_POSTS)
        public = await client.get("/api/v1/posts")

    _assert_refused(refused, 403, "not_author")
    _assert_refused(written, 403, "not_author")
    assert public.status_code == 200


async def test_写作接口只对作者开放__名单里的作者(
    postgres_url: str, db_session: AsyncSession
) -> None:
    await add_writer(db_session, WRITER)

    async with admin_client(postgres_url, sub=WRITER, open_writing=True) as client:
        listed = await client.get(_POSTS)
        await db_session.execute(delete(AuthorAccount).where(AuthorAccount.user_id == WRITER))
        await db_session.commit()
        removed = await client.get(_POSTS)

    assert listed.status_code == 200, listed.text
    _assert_refused(removed, 403, "not_started")


async def test_旧凭据再写入__名单里的作者注销后写作接口也拒绝(
    postgres_url: str, db_session: AsyncSession
) -> None:
    await add_writer(db_session, WRITER)
    db_session.add(DeletedAccount(user_id=WRITER))
    await db_session.commit()
    draft = {"id": str(uuid.uuid4()), "title": "标题"}

    async with admin_client(postgres_url, sub=WRITER) as client:
        read = await client.get(_POSTS)
        written = await client.post(_POSTS, json=draft)
        reviewed = [
            await client.post(f"{_POSTS}/{uuid.uuid4()}/{action}", json={"version": 1})
            for action in ("submit", "withdraw")
        ]

    for response in (read, written, *reviewed):
        _assert_refused(response, 401, "unauthenticated")
    assert (await db_session.execute(select(PostWorkingCopy.id))).all() == []


async def test_旧凭据再写入__注销通知在守卫查询之间提交仍是401(
    postgres_url: str, db_session: AsyncSession, monkeypatch: pytest.MonkeyPatch
) -> None:
    await add_writer(db_session, WRITER)

    async def after_the_notice(session: AsyncSession, user_id: str) -> WriterRecord:
        # what the notice commits: the marker, and the account off the list
        db_session.add(DeletedAccount(user_id=user_id))
        await db_session.execute(delete(AuthorAccount).where(AuthorAccount.user_id == user_id))
        await db_session.commit()
        return await find_writer(session, user_id)

    monkeypatch.setattr(admin, "find_writer", after_the_notice)

    async with admin_client(postgres_url, sub=WRITER) as client:
        response = await client.get(_POSTS)

    _assert_refused(response, 401, "unauthenticated")


async def test_写作接口只对作者开放__站长也在名单里仍是站长(
    postgres_url: str, db_session: AsyncSession
) -> None:
    await add_writer(db_session, AUTHOR)
    db_session.add(PostWorkingCopy(title="站长的草稿"))  # no user_id: the owner's
    await db_session.commit()

    async with admin_client(postgres_url) as client:
        response = await client.get(_POSTS)

    assert response.status_code == 200
    assert response.json()["total"] == 1


async def test_写作接口只对作者开放__站长有已注销标记仍放行(
    postgres_url: str, db_session: AsyncSession
) -> None:
    db_session.add(DeletedAccount(user_id=AUTHOR))
    await db_session.commit()

    async with admin_client(postgres_url) as client:
        read = await client.get(_POSTS)
        written = await client.post(_POSTS, json={"id": str(uuid.uuid4()), "title": "标题"})

    # deliberate: the owner is named by the configuration, so no marker is looked up
    assert (read.status_code, written.status_code) == (200, 201)


async def test_写作接口只对作者开放__没配置站长时名单里的账号也拒绝(
    postgres_url: str, db_session: AsyncSession
) -> None:
    await add_writer(db_session, WRITER)

    async with admin_client(postgres_url, sub=WRITER, author=None) as client:
        response = await client.get(_POSTS)

    _assert_refused(response, 403, "not_author")


async def test_写作接口只对作者开放__名单查询失败不放行(
    postgres_url: str, db_session: AsyncSession, monkeypatch: pytest.MonkeyPatch
) -> None:
    await add_writer(db_session, WRITER)

    async def unreachable(session: AsyncSession, user_id: str) -> WriterRecord:
        raise OperationalError("SELECT", {}, ConnectionError("database is gone"))

    monkeypatch.setattr(admin, "find_writer", unreachable)

    async with admin_client(postgres_url, sub=WRITER) as client:
        response = await client.get(_POSTS)
    async with admin_client(postgres_url) as client:
        owner = await client.get(_POSTS)

    assert response.status_code >= 500, response.text
    assert response.json().get("code") != "not_author"
    # the owner is named by the configuration and needs no list
    assert owner.status_code == 200


@pytest.mark.parametrize(
    ("sub", "owner_id", "is_owner"),
    [(AUTHOR, None, True), (WRITER, WRITER, False)],
    ids=["站长", "名单里的作者"],
)
async def test_写作接口只对作者开放__放行后带出归属(
    postgres_url: str, db_session: AsyncSession, sub: str, owner_id: str | None, is_owner: bool
) -> None:
    await add_writer(db_session, WRITER)
    await add_writer(db_session, AUTHOR)  # listing the owner changes nothing
    app = build_app(postgres_url, open_writing=True)
    probe = APIRouter(
        prefix=_PROBE,
        route_class=admin_router.route_class,
        dependencies=admin_router.dependencies,
    )

    @probe.get("/writer")
    async def _probe_writer(request: Request) -> tuple[str | None, bool]:
        writer = admin.current_writer(request)
        return writer.owner_id, writer.is_owner

    app.include_router(probe)

    async with admin_client(postgres_url, sub=sub, app=app) as client:
        response = await client.get(f"{_PROBE}/writer")

    assert response.status_code == 200, response.text
    assert response.json() == [owner_id, is_owner]


async def test_本机备份按账号分开__账号区分值(postgres_url: str, db_session: AsyncSession) -> None:
    await add_writer(db_session, WRITER)
    await add_writer(db_session, WRITER_B)

    answers = []
    for sub in (AUTHOR, WRITER, WRITER_B):
        async with admin_client(postgres_url, sub=sub, open_writing=True) as client:
            answers.append(await client.get("/api/v1/admin/me"))

    assert [r.status_code for r in answers] == [200, 200, 200], answers[0].text
    owner, writer, other = (r.json() for r in answers)
    assert owner == {"isOwner": True, "backupScope": None}
    assert (writer["isOwner"], other["isOwner"]) == (False, False)
    assert re.fullmatch("[0-9a-f]{16}", writer["backupScope"])
    assert writer["backupScope"] != other["backupScope"]
    assert WRITER not in answers[1].text


async def test_写请求只接受本站来源__本站来源(postgres_url: str) -> None:
    async with admin_client(postgres_url) as client:
        response = await client.post(_POSTS, json={"id": str(uuid.uuid4())})

    assert response.status_code == 201
    assert response.headers["cache-control"] == _NO_STORE
    assert "access-control-allow-origin" not in response.headers


@pytest.mark.parametrize(
    "origin",
    ["https://curryxu.com", "https://mysecretary.curryxu.com", "null", None, f"{SITE}/"],
)
async def test_写请求只接受本站来源__其他子域或缺失来源(
    postgres_url: str, origin: str | None
) -> None:
    async with admin_client(postgres_url, origin=origin) as client:
        response = await client.post(_POSTS)

    _assert_refused(response, 403, "origin_not_allowed")


async def test_写请求只接受本站来源__来源先于令牌检查(postgres_url: str) -> None:
    async with admin_client(postgres_url, cookie=None, origin="https://curryxu.com") as client:
        response = await client.post(_POSTS)

    _assert_refused(response, 403, "origin_not_allowed")


async def test_写请求只接受本站来源__读请求不要求Origin(postgres_url: str) -> None:
    async with admin_client(postgres_url, origin=None) as client:
        response = await client.get(_POSTS)

    assert response.status_code == 200


@pytest.mark.parametrize(
    ("cookie", "origin", "status", "code"),
    [
        (None, SITE, 401, "unauthenticated"),
        (token(), "https://curryxu.com", 403, "origin_not_allowed"),
    ],
    ids=["未登录", "错误来源"],
)
@pytest.mark.parametrize("content", [b"{", b"\xff\xfe\x00"], ids=["坏JSON", "非UTF8"])
async def test_写作接口只对作者开放__拒绝先于解析请求体(
    postgres_url: str, cookie: str | None, origin: str, status: int, code: str, content: bytes
) -> None:
    app = _probe_app(postgres_url)
    async with admin_client(postgres_url, app=app, cookie=cookie, origin=origin) as client:
        response = await client.post(
            _PROBE, content=content, headers={"Content-Type": "application/json"}
        )

    _assert_refused(response, status, code)


async def test_身份服务不可用时拒绝__取不到公钥时写请求503且公开接口照常(postgres_url: str) -> None:
    def down(_: httpx.Request) -> httpx.Response:
        raise httpx.ConnectTimeout("timed out")

    app = build_app(postgres_url)
    async with (
        admin_client(postgres_url, app=app) as client,
        httpx.AsyncClient(transport=httpx.MockTransport(down)) as keys,
    ):
        app.state.token_verifier.http = keys
        response = await client.post(_POSTS)
        public = await client.get("/api/v1/posts")

    _assert_refused(response, 503, "auth_unavailable")
    assert public.status_code == 200


async def test_写作接口的响应不被缓存__成功与各类错误响应(postgres_url: str) -> None:
    app = _probe_app(postgres_url)
    async with admin_client(postgres_url, app=app) as client:
        responses = [
            await client.get(_POSTS),
            await client.get(_POSTS, params={"page": 0}),
            await client.get("/api/v1/admin/nothing"),
            await client.delete(_POSTS),
            await client.get(f"{_PROBE}/boom"),
        ]

    assert [r.status_code for r in responses] == [200, 400, 404, 405, 500]
    for response in responses:
        assert response.headers["cache-control"] == _NO_STORE, response.status_code


async def test_写作接口的响应不被缓存__公开接口的响应头不变(postgres_url: str) -> None:
    app = _probe_app(postgres_url)
    async with admin_client(postgres_url, app=app) as client:
        listed = await client.get("/api/v1/posts")
        invalid = await client.get("/api/v1/posts", params={"page": 0})

    assert listed.headers["cache-control"] == "no-cache"
    assert "cache-control" not in invalid.headers


async def test_字段限制与错误定位__请求体超过1MB返回413(postgres_url: str) -> None:
    app = _probe_app(postgres_url)
    async with admin_client(postgres_url, app=app) as client:
        too_large = await client.post(_PROBE, content=b" " * (_LIMIT + 1))
        at_limit = await client.post(_PROBE, content=b" " * _LIMIT)
        public = await client.post("/api/v1/posts", content=b" " * (_LIMIT + 1))

    assert too_large.status_code == 413
    assert too_large.headers["content-type"].startswith("application/problem+json")
    assert too_large.headers["cache-control"] == _NO_STORE
    assert at_limit.status_code == 400
    assert public.status_code == 405


def _errors(response: httpx.Response) -> set[tuple[str, str]]:
    _assert_refused(response, 400, "validation_failed")
    errors = response.json()["errors"]
    # fixed Chinese wording, never pydantic's, which can quote the input
    assert all(set(e) == {"field", "code", "message"} for e in errors)
    assert {e["message"] for e in errors} <= {"此项必填", "内容过长", "格式不正确"}
    return {(e["field"], e["code"]) for e in errors}


async def test_字段限制与错误定位__校验失败带字段名且不回显输入(postgres_url: str) -> None:
    app = _probe_app(postgres_url)
    async with admin_client(postgres_url, app=app) as client:
        invalid = await client.post(
            _PROBE, json={"title": "ZZTITLE", "version": "ZZVERSION", "ZZKEY": "ZZVALUE"}
        )
        not_json = await client.post(
            _PROBE, content=b'{"title": ZZ', headers={"Content-Type": "application/json"}
        )
        not_utf8 = await client.post(
            _PROBE, content=b"\xff\xfeZZ", headers={"Content-Type": "application/json"}
        )
        bad_id = await client.get(f"{_PROBE}/ZZID")
        bad_query = await client.get(_POSTS, params={"page_size": "ZZSIZE"})

    assert _errors(invalid) == {
        ("title", "too_long"),
        ("bodyMarkdown", "required"),
        ("version", "invalid_format"),
        ("body", "invalid_format"),  # the unknown field, whose name is the client's own text
    }
    assert _errors(not_json) == {("body", "invalid_format")}
    assert _errors(not_utf8) == {("body", "invalid_format")}
    assert _errors(bad_id) == {("postId", "invalid_format")}
    assert _errors(bad_query) == {("pageSize", "invalid_format")}
    for response in (invalid, not_json, not_utf8, bad_id, bad_query):
        assert "ZZ" not in response.text


async def test_字段限制与错误定位__公开接口错误体不变(postgres_url: str) -> None:
    async with admin_client(postgres_url) as client:
        response = await client.get("/api/v1/posts", params={"page_size": 51})

    message = ["query.page_size: Input should be less than or equal to 50"]
    assert response.json() == {
        "type": "about:blank",
        "title": "Bad Request",
        "status": 400,
        "detail": message[0],
        "statusCode": 400,
        "message": message,
        "error": "Bad Request",
    }


def test_字段限制与错误定位__接口契约里的引用都能解析(postgres_url: str) -> None:
    spec = build_app(postgres_url).openapi()
    schemas = spec["components"]["schemas"]

    def refs(node: object) -> list[str]:
        if isinstance(node, dict):
            found = [node["$ref"]] if "$ref" in node else []
            return found + [ref for value in node.values() for ref in refs(value)]
        if isinstance(node, list):
            return [ref for value in node for ref in refs(value)]
        return []

    assert {"code", "errors", "current"} <= set(schemas["ProblemDetails"]["properties"])
    assert {"FieldError", "CurrentVersion"} <= set(schemas)
    assert all(ref.removeprefix("#/components/schemas/") in schemas for ref in refs(spec))


def _admin_operations(app: FastAPI) -> set[tuple[str, str]]:
    """Every (method, path) under the admin prefix, read from what the app really serves."""
    return {
        (method, route.path)
        for route in iter_route_contexts(app.routes)
        if route.path and route.path.startswith("/api/v1/admin")
        # a mount or a websocket has no methods: asked for anyway, so it cannot slip by
        for method in getattr(route, "methods", None) or ("GET",)
    }


def _review_operations(operations: set[tuple[str, str]]) -> set[tuple[str, str]]:
    """Those of reviewing, of pen names and bios too, and of the admin pages: nobody but the site
    owner is told that they exist."""
    hidden = (f"{_REVIEWS}/", f"{_PROFILE_REVIEWS}/", f"{_SITE}/")
    return {(method, path) for method, path in operations if f"{path}/".startswith(hidden)}


_SITE_OPERATIONS = {
    ("GET", _SITE),
    ("GET", f"{_SITE}/posts"),
    ("POST", f"{_SITE}/posts/{{post_id}}/unpublish"),
    ("POST", f"{_SITE}/posts/{{post_id}}/restore"),
    ("GET", f"{_SITE}/writers"),
    ("POST", f"{_SITE}/writers/stop"),
    ("POST", f"{_SITE}/writers/resume"),
}


# what a path converter accepts; a plain parameter and {name:uuid} take a UUID
_CONVERTED = {"path": "a/b", "int": "1", "float": "1.5"}


def _address(path: str) -> str:
    """A real address for a registered path. ``a/b`` keeps a {rest:path} route from being
    answered by a one-segment route beside it."""
    return re.sub(
        r"\{[^}:]+(?::(\w+))?\}",
        lambda found: _CONVERTED.get(found[1], str(uuid.uuid4())),
        path,
    )


async def _answers(
    client: httpx.AsyncClient, operations: set[tuple[str, str]]
) -> dict[tuple[str, str], tuple[int, str | None, str | None]]:
    """Status, problem code and cache header of each operation, as this caller gets them."""
    answers = {}
    for method, path in sorted(operations):
        response = await client.request(method, _address(path))
        # an answer to HEAD has no body, so no code to read
        is_json = method != "HEAD" and "json" in response.headers.get("content-type", "")
        answers[method, path] = (
            response.status_code,
            response.json().get("code") if is_json else None,
            response.headers.get("cache-control"),
        )
    return answers


def _refused(
    operations: set[tuple[str, str]], status: int, code: str
) -> dict[tuple[str, str], tuple[int, str | None, str | None]]:
    return {(m, p): (status, None if m == "HEAD" else code, _NO_STORE) for m, p in operations}


async def test_写作接口只对作者开放__每一个注册的写作路由都拒绝未登录请求(
    postgres_url: str,
) -> None:
    app = build_app(postgres_url)
    operations = _admin_operations(app)
    one = f"{_POSTS}/{{post_id}}"
    # so that finding nothing cannot pass
    assert operations >= {
        ("GET", _POSTS),
        ("POST", _POSTS),
        ("GET", one),
        ("PUT", one),
        ("POST", f"{one}/publish"),
        ("POST", f"{one}/unpublish"),
        ("POST", f"{one}/discard"),
        ("POST", f"{one}/delete"),
        ("GET", "/api/v1/admin/tags"),
    }
    assert operations >= _SITE_OPERATIONS

    # no cookie; the right Origin, so that writes are refused for the missing login alone
    async with admin_client(postgres_url, cookie=None, app=app) as client:
        answers = await _answers(client, operations)

    assert answers == _refused(operations, 401, "unauthenticated")


@pytest.mark.parametrize(
    ("mfa", "sub", "code"),
    [(True, STRANGER, "not_author"), (False, AUTHOR, "mfa_required")],
    ids=["非作者", "作者未过两步验证"],
)
async def test_写作接口只对作者开放__每一个注册的写作路由都拒绝无权账号(
    postgres_url: str, mfa: bool, sub: str, code: str
) -> None:
    app = build_app(postgres_url)
    operations = _admin_operations(app)
    assert len(operations) >= 9

    # a valid token and the right Origin: only the second factor or the account is wrong
    async with admin_client(postgres_url, mfa=mfa, sub=sub, app=app) as client:
        answers = await _answers(client, operations)

    reviews = _review_operations(operations)
    assert reviews >= {
        ("GET", _REVIEWS),
        ("GET", _PROFILE_REVIEWS),
        ("POST", f"{_PROFILE_REVIEWS}/approve"),
        ("POST", f"{_PROFILE_REVIEWS}/return"),
    }
    # the site owner without the second factor is told so there too; to others nothing is there
    hidden = reviews if sub != AUTHOR else set()
    assert answers == {
        **_refused(operations - hidden, 403, code),
        **dict.fromkeys(hidden, (404, None, _NO_STORE)),
    }


async def test_审核接口只对站长开放__没配置站长时谁都一样(
    postgres_url: str, db_session: AsyncSession
) -> None:
    await add_writer(db_session, WRITER)
    app = build_app(postgres_url, author=None)
    operations = _review_operations(_admin_operations(app))
    assert operations

    async with admin_client(postgres_url, app=app):
        for sub in (AUTHOR, WRITER, STRANGER):
            async with same_app_client(app, sub=sub) as client:
                answers = await _answers(client, operations)
            assert answers == dict.fromkeys(operations, (404, None, _NO_STORE))


async def test_别人打开后台是不存在__名单里的作者与错误来源(
    postgres_url: str, db_session: AsyncSession
) -> None:
    await add_writer(db_session, WRITER)
    app = build_app(postgres_url)
    writes = {(method, path) for method, path in _SITE_OPERATIONS if method != "GET"}

    async with admin_client(postgres_url, app=app, sub=WRITER) as writer:
        hidden = await _answers(writer, _SITE_OPERATIONS)
    async with admin_client(postgres_url, app=app, origin="https://curryxu.com") as owner:
        refused = await _answers(owner, writes)

    assert hidden == dict.fromkeys(_SITE_OPERATIONS, (404, None, _NO_STORE))
    assert refused == dict.fromkeys(writes, (403, "origin_not_allowed", _NO_STORE))


async def test_审核接口只对站长开放__不查作者名单(
    postgres_url: str, monkeypatch: pytest.MonkeyPatch
) -> None:
    async def unreachable(session: AsyncSession, user_id: str) -> WriterRecord:
        raise OperationalError("SELECT", {}, ConnectionError("database is gone"))

    monkeypatch.setattr(admin, "find_writer", unreachable)
    monkeypatch.setattr(admin, "refuse_deleted", unreachable)

    async with admin_client(postgres_url, sub=WRITER) as client:
        refused = await client.get(_REVIEWS)
    async with admin_client(postgres_url) as client:
        read = await client.get(_REVIEWS)

    assert (refused.status_code, read.status_code) == (404, 200)


async def test_审核接口只对站长开放__写请求的检查次序(postgres_url: str) -> None:
    app = build_app(postgres_url)
    probe = APIRouter(
        prefix=f"{_REVIEWS}/probe",
        route_class=admin.OwnerRoute,
        dependencies=[Depends(admin.require_owner)],
    )

    @probe.post("", status_code=204)
    async def _probe_decision(body: _Body) -> None:
        return None

    app.include_router(probe)
    good = b'{"title": "a", "bodyMarkdown": "b", "version": 1}'

    async def send(
        content: bytes, *, path: str = f"{_REVIEWS}/probe", origin: str | None = SITE, **who: Any
    ) -> httpx.Response:
        headers = {"Content-Type": "application/json"}
        async with admin_client(postgres_url, app=app, origin=origin, **who) as client:
            return await client.post(path, content=content, headers=headers)

    assert (await send(good)).status_code == 204
    _assert_refused(await send(b"{"), 400, "validation_failed")
    # each of the others is refused for the first thing that is wrong, never for the body
    for content in (good, b"{", b"\xff\xfe\x00"):
        for origin in (None, "https://curryxu.com"):
            _assert_refused(await send(content, origin=origin), 403, "origin_not_allowed")
            _assert_refused(await send(content, origin=origin, mfa=False), 403, "mfa_required")
            _assert_refused(await send(content, origin=origin, cookie=None), 401, "unauthenticated")
            for mfa in (True, False):
                who: dict[str, Any] = {"origin": origin, "sub": STRANGER, "mfa": mfa}
                refused = await send(content, **who)
                missing = await send(content, path="/api/v1/admin/no-such", **who)
                assert refused.status_code == 404
                assert refused.content == missing.content
                assert refused.headers.multi_items() == missing.headers.multi_items()


_NOW = datetime(2030, 1, 1, 4, 0, tzinfo=UTC)


def _one_write_a_minute(app: FastAPI, now: datetime = _NOW) -> KeyedWindowCounter:
    """With room for one, a second count of anything shows at once."""
    app.state.clock = lambda: now
    rate = app.state.write_rate = KeyedWindowCounter(1, 60)
    return rate


async def test_写请求的频率上限__连续写(postgres_url: str, db_session: AsyncSession) -> None:
    await add_writer(db_session, WRITER)
    await add_writer(db_session, WRITER_B)
    app = build_app(postgres_url, open_writing=True)
    now = _NOW
    app.state.clock = lambda: now
    post_id = str(uuid.uuid4())
    one = f"{_POSTS}/{post_id}"
    saved = {"slug": "", "title": "标题", "summary": "", "bodyMarkdown": "", "version": 1}

    async with (
        admin_client(postgres_url, app=app, sub=WRITER) as writer,
        same_app_client(app, sub=WRITER_B) as other,
    ):
        created = await writer.post(_POSTS, json={"id": post_id, "title": "标题"})
        saves = [await writer.put(one, json=saved) for _ in range(119)]
        now = _NOW + timedelta(seconds=20)
        refused = await writer.put(one, json={**saved, "title": "改过"})
        read = await writer.get(one)
        others = await other.post(_POSTS, json={"id": str(uuid.uuid4())})
        now = _NOW + timedelta(seconds=60)
        later = await writer.put(one, json={**saved, "title": "改过"})

    assert created.status_code == 201, created.text
    assert {r.status_code for r in saves} == {200}
    _assert_refused(refused, 429, "too_fast")
    assert refused.json()["message"] == "操作太快，40 秒后再试"
    assert refused.json()["retryAfterSeconds"] == 40
    assert refused.headers["retry-after"] == "40"
    # reading goes on, and shows that nothing was written
    assert read.status_code == 200, read.text
    assert (read.json()["title"], read.json()["version"]) == ("标题", 1)
    assert others.status_code == 201, others.text
    assert later.status_code == 200, later.text


async def test_写请求的频率上限__站长不受限(postgres_url: str) -> None:
    app = build_app(postgres_url)
    app.state.clock = lambda: _NOW
    post = {"id": str(uuid.uuid4()), "title": "标题"}

    async with admin_client(postgres_url, app=app) as owner:
        answers = [(await owner.post(_POSTS, json=post)).status_code for _ in range(121)]
        rate = _one_write_a_minute(app)
        answers.append((await owner.post(_POSTS, json=post)).status_code)

    assert answers == [201] + [200] * 121
    assert rate.take(AUTHOR, _NOW) == 0, "the owner's writes are not even counted"


async def test_写请求的频率上限__一次请求只计一次且读不计(
    postgres_url: str, db_session: AsyncSession
) -> None:
    await add_writer(db_session, WRITER)
    app = build_app(postgres_url, open_writing=True)
    _one_write_a_minute(app)
    post = {"id": str(uuid.uuid4()), "title": "标题"}

    async with admin_client(postgres_url, app=app, sub=WRITER) as writer:
        before = await writer.get(_POSTS)
        first = await writer.post(_POSTS, json=post)
        second = await writer.post(_POSTS, json=post)
        after = await writer.get(_POSTS)

    assert (before.status_code, first.status_code, after.status_code) == (200, 201, 200)
    _assert_refused(second, 429, "too_fast")


@pytest.mark.parametrize(
    ("reason", "status", "code"),
    [
        ("已注销", 401, "unauthenticated"),
        ("不在名单", 403, "not_author"),
        ("未过两步验证", 403, "mfa_required"),
        ("错误来源", 403, "origin_not_allowed"),
        ("写作关闭", 403, "writing_paused"),
    ],
)
async def test_写请求的频率上限__被拒绝的请求不计(
    postgres_url: str, db_session: AsyncSession, reason: str, status: int, code: str
) -> None:
    if reason not in ("不在名单", "未过两步验证"):
        await add_writer(db_session, WRITER)
    if reason == "已注销":
        db_session.add(DeletedAccount(user_id=WRITER))
        await db_session.commit()
    app = build_app(postgres_url)
    # the present: the app clears the marks of accounts deleted more than a day ago
    now = datetime.now(UTC)
    rate = _one_write_a_minute(app, now)

    async with admin_client(
        postgres_url,
        app=app,
        sub=WRITER,
        mfa=reason != "未过两步验证",
        origin="https://curryxu.com" if reason == "错误来源" else SITE,
    ) as writer:
        answers = [await writer.post(_POSTS, json={"id": str(uuid.uuid4())}) for _ in range(2)]

    for answer in answers:
        _assert_refused(answer, status, code)
    assert rate.take(WRITER, now) == 0, "a refused request was counted"


async def test_写请求的频率上限__每一个写路由都受限读路由都不受限(
    postgres_url: str, db_session: AsyncSession
) -> None:
    await add_writer(db_session, WRITER)
    app = build_app(postgres_url, open_writing=True)
    rate = _one_write_a_minute(app)
    assert rate.take(WRITER, _NOW) == 0
    operations = _admin_operations(app)
    # the site owner's alone: to a writer nothing is there, so nothing is counted either
    reviews = _review_operations(operations)
    assert {method for method, _ in reviews} == {"GET", "POST"}
    writes = {
        (method, path) for method, path in operations - reviews if method not in ("GET", "HEAD")
    }
    image = "/api/v1/admin/media/{media_id}"
    # so that finding nothing cannot pass
    assert writes >= {
        ("POST", _POSTS),
        ("PUT", "/api/v1/admin/profile"),
        ("PUT", image),
        ("POST", f"{image}/delete"),
        ("POST", f"{image}/restore"),
        ("POST", f"{_POSTS}/{{post_id}}/submit"),
        ("POST", f"{_POSTS}/{{post_id}}/withdraw"),
    }

    async with admin_client(postgres_url, app=app, sub=WRITER) as writer:
        answers = await _answers(writer, operations)

    limited = (429, "too_fast", _NO_STORE)
    assert {operation for operation, got in answers.items() if got == limited} == writes
    assert {answers[operation] for operation in reviews} == {(404, None, _NO_STORE)}


def test_写请求的频率上限__每分钟一百二十次且过期就清掉(postgres_url: str) -> None:
    state = build_app(postgres_url).state

    assert (state.write_rate.limit, state.write_rate.window_seconds) == (120, 60)
    # cleared by the loop that clears every counter kept by account id
    assert any(counter is state.write_rate for counter in state.account_counters)


def test_写请求的频率上限__每个写作路由都声明429(postgres_url: str) -> None:
    app = build_app(postgres_url)
    paths = app.openapi()["paths"]

    operations = _admin_operations(app)
    # the site owner, whose writes are not limited, is the only one the others answer
    for method, path in operations - _review_operations(operations):
        # HEAD is left out of the schema (export-repeat design D12)
        if method != "HEAD":
            assert "429" in paths[path][method.lower()]["responses"], (method, path)

"""owner-stats: what the site owner's admin console is told, and who may ask."""

from __future__ import annotations

import logging
import time
import uuid
from collections.abc import AsyncIterator, Callable, Iterator
from contextlib import asynccontextmanager
from datetime import UTC, date, datetime, timedelta
from typing import Any

import httpx
import jwt
import pytest
from fastapi import FastAPI
from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.content.authors.models import AuthorProfile
from app.content.interactions.models import PostFavorite, PostLike, PostViewCount, SiteViewDay
from app.content.models import Post, PostWorkingCopy
from app.content.owner_stats import repositories
from app.content.review.models import PostReview
from tests.auth_keys import claims as token_claims
from tests.auth_keys import make_keypair, sign
from tests.integration.admin_client import (
    AUTHOR,
    JWK,
    KEY,
    STRANGER,
    WRITER,
    WRITER_B,
    add_writer,
    admin_client,
    build_app,
    token,
)
from tests.integration.posts_factory import make_post, make_profile

_BASE = "/api/v1/internal/owner"
_OTHER_KEY, _ = make_keypair("admin")
# 2027-01-10 00:30 in Shanghai, still the 9th in UTC: days are the author's
_NOW = datetime(2027, 1, 9, 16, 30, tzinfo=UTC)
_TODAY = date(2027, 1, 10)
_AT = datetime(2026, 12, 1, 8, 0, tzinfo=UTC)
# every endpoint, each with a request it accepts
_REQUESTS: list[tuple[str, str, dict[str, Any] | None]] = [
    ("GET", f"{_BASE}/overview", None),
    ("POST", f"{_BASE}/users", {"ids": [WRITER]}),
    ("POST", f"{_BASE}/user", {"id": WRITER}),
    ("GET", f"{_BASE}/todo", None),
]


def _query_token(kid: str = "admin", **claims: object) -> str:
    merged = {"aud": "blog-owner", "type": "owner.query", "sub": AUTHOR, "amr": ..., **claims}
    return sign(KEY, kid, **merged)


def _signed_with(algorithm: str, key: Any) -> str:
    """An otherwise acceptable query token under another algorithm than RS256."""
    payload = token_claims(aud="blog-owner", type="owner.query", sub=AUTHOR, amr=...)
    return jwt.encode(payload, key, algorithm=algorithm, headers={"kid": "admin"})


def _bearer(value: str | None = None) -> dict[str, str]:
    return {"Authorization": f"Bearer {value or _query_token()}"}


def _app(postgres_url: str, *, author: str | None = AUTHOR, **settings: Any) -> FastAPI:
    app = build_app(postgres_url, author=author, **{"view_count_enabled": True, **settings})
    app.state.clock = lambda: _NOW
    return app


@asynccontextmanager
async def _console(postgres_url: str, app: FastAPI) -> AsyncIterator[httpx.AsyncClient]:
    # the console calls from its server: no browser cookie, no Origin
    async with admin_client(postgres_url, app=app, cookie=None, origin=None) as client:
        yield client


async def _answers(
    client: httpx.AsyncClient, headers: dict[str, str] | dict[bytes, bytes]
) -> list[httpx.Response]:
    return [
        await client.request(method, path, json=body, headers=headers)
        for method, path, body in _REQUESTS
    ]


async def _ask(postgres_url: str, method: str, path: str, body: object = None) -> httpx.Response:
    async with _console(postgres_url, _app(postgres_url)) as client:
        return await client.request(method, _BASE + path, json=body, headers=_bearer())


@pytest.fixture(autouse=True)
def _restore_log_level() -> Iterator[None]:
    level = logging.getLogger().level
    yield
    logging.getLogger().setLevel(level)


async def test_只认站长查询令牌__合格令牌(postgres_url: str) -> None:
    async with _console(postgres_url, _app(postgres_url)) as client:
        answers = await _answers(client, _bearer())

    assert [a.status_code for a in answers] == [200] * 4, [a.text for a in answers]


# builds the Authorization header of each refused request; tokens are signed when the case runs
_REFUSED: dict[str, Callable[[], str | None]] = {
    "没有令牌": lambda: None,
    "Basic": lambda: f"Basic {_query_token()}",
    "Bearer 后为空": lambda: "Bearer ",
    "别的私钥": lambda: (
        f"Bearer {sign(_OTHER_KEY, 'admin', aud='blog-owner', type='owner.query', sub=AUTHOR)}"
    ),
    "alg none": lambda: f"Bearer {_signed_with('none', None)}",
    "alg HS256": lambda: f"Bearer {_signed_with('HS256', JWK['n'])}",
    "alg RS512": lambda: f"Bearer {_signed_with('RS512', KEY)}",
    "别的 iss": lambda: f"Bearer {_query_token(iss='https://evil.example')}",
    "受众 curryxu": lambda: f"Bearer {_query_token(aud='curryxu')}",
    "过期 31 秒": lambda: f"Bearer {_query_token(exp=int(time.time()) - 31)}",
    "没有 exp": lambda: f"Bearer {_query_token(exp=...)}",
    "没有 type": lambda: f"Bearer {_query_token(type=...)}",
    "别的 type": lambda: f"Bearer {_query_token(type='account.deleted')}",
    "访问令牌": lambda: f"Bearer {token()}",
    "注销通知令牌": lambda: f"Bearer {_query_token(aud='blog-events', type='account.deleted')}",
}


@pytest.mark.parametrize("case", _REFUSED)
async def test_只认站长查询令牌__令牌不合格(postgres_url: str, case: str) -> None:
    async with _console(postgres_url, _app(postgres_url)) as client:
        value = _REFUSED[case]()
        answers = await _answers(client, {} if value is None else {"Authorization": value})

    for answer in answers:
        assert answer.status_code == 401
        assert answer.headers["content-type"].startswith("application/problem+json")
        assert answer.json()["code"] == "unauthenticated"


async def test_只认站长查询令牌__令牌不合格_不读Cookie(postgres_url: str) -> None:
    async with _console(postgres_url, _app(postgres_url)) as client:
        answers = await _answers(client, {"Cookie": f"cx_access={_query_token()}"})

    assert [a.status_code for a in answers] == [401] * 4


@pytest.mark.parametrize("path", ["/users", "/user"])
@pytest.mark.parametrize("content", [b"{", b'{"ids": 1}', b"\xff"])
async def test_只认站长查询令牌__令牌不合格_请求体有错(
    postgres_url: str, path: str, content: bytes
) -> None:
    headers = {"Content-Type": "application/json"}
    async with _console(postgres_url, _app(postgres_url)) as client:
        answer = await client.post(_BASE + path, content=content, headers=headers)

    assert answer.status_code == 401


@pytest.mark.parametrize("case", ["别的账号", "非 ASCII 的账号", "没有配置站长"])
async def test_只认站长查询令牌__不是站长(postgres_url: str, case: str) -> None:
    sub = {"别的账号": STRANGER, "非 ASCII 的账号": "é\ud800", "没有配置站长": AUTHOR}[case]
    author = None if case == "没有配置站长" else AUTHOR
    # the switch is off: a stranger learns nothing of it
    app = _app(postgres_url, author=author, view_count_enabled=False)
    async with _console(postgres_url, app) as client:
        answers = await _answers(client, _bearer(_query_token(sub=sub)))

    assert [a.status_code for a in answers] == [403] * 4
    assert {a.json()["code"] for a in answers} == {"not_owner"}


async def test_只认站长查询令牌__取不到公钥(postgres_url: str) -> None:
    def fail(_: httpx.Request) -> httpx.Response:
        raise httpx.ConnectError("unreachable")

    app = _app(postgres_url)
    async with (
        _console(postgres_url, app) as client,
        httpx.AsyncClient(transport=httpx.MockTransport(fail)) as keys,
    ):
        app.state.token_verifier.http = keys
        answers = await _answers(client, _bearer())

    assert [a.status_code for a in answers] == [503] * 4
    assert {a.json()["code"] for a in answers} == {"auth_unavailable"}
    assert all("no-store" in a.headers["cache-control"] for a in answers)


async def test_只认站长查询令牌__其他接口拒绝查询令牌(
    postgres_url: str, db_session: AsyncSession
) -> None:
    await add_writer(db_session, WRITER)
    query = _query_token()
    async with _console(postgres_url, _app(postgres_url, reactions_enabled=True)) as client:
        answers = [
            await client.get("/api/v1/admin/posts", headers={"Cookie": f"cx_access={query}"}),
            await client.get("/api/v1/me/export", headers={"Cookie": f"cx_access={query}"}),
            await client.post("/api/v1/internal/account-events", headers=_bearer(query)),
        ]

    assert [a.status_code for a in answers] == [401] * 3, [a.text for a in answers]


async def test_站长接口不缓存不记内容__响应头(postgres_url: str) -> None:
    app = _app(postgres_url)
    async with _console(postgres_url, app) as client:
        answers = [
            *await _answers(client, _bearer()),
            *await _answers(client, {}),
            *await _answers(client, _bearer(_query_token(sub=STRANGER))),
            await client.get(f"{_BASE}/overview?days=14", headers=_bearer()),
            await client.get(f"{_BASE}/nothing", headers=_bearer()),
        ]

    assert [a.status_code for a in answers] == [200] * 4 + [401] * 4 + [403] * 4 + [400, 404]
    assert all("no-store" in a.headers["cache-control"] for a in answers)


async def test_站长接口不缓存不记内容__日志(
    postgres_url: str, caplog: pytest.LogCaptureFixture
) -> None:
    query = _query_token()
    app = _app(postgres_url, log_level="DEBUG")
    async with _console(postgres_url, app) as client:
        answers = await _answers(client, _bearer(query))
        await client.post(f"{_BASE}/users", json={"ids": [WRITER] * 51}, headers=_bearer(query))

    assert [a.status_code for a in answers] == [200] * 4
    logged = caplog.text + "".join(str(vars(record)) for record in caplog.records)
    for secret in (WRITER, AUTHOR, query, *query.split(".")):
        assert secret not in logged


async def test_站长接口不缓存不记内容__响应头与日志_处理失败(
    postgres_url: str, caplog: pytest.LogCaptureFixture, monkeypatch: pytest.MonkeyPatch
) -> None:
    async def _fail(_: AsyncSession, __: str) -> int:
        raise RuntimeError("database gone")

    monkeypatch.setattr(repositories, "count_reactions", _fail)
    query = _query_token()
    app = _app(postgres_url, log_level="DEBUG")
    async with _console(postgres_url, app) as client:
        answer = await client.post(f"{_BASE}/users", json={"ids": [WRITER]}, headers=_bearer(query))

    assert answer.status_code == 500
    assert "no-store" in answer.headers["cache-control"]
    logged = caplog.text + "".join(str(vars(record)) for record in caplog.records)
    assert "database gone" in logged  # the failure was logged, so there is a log to search
    for secret in (WRITER, AUTHOR, query, *query.split(".")):
        assert secret not in logged


async def _day(session: AsyncSession, ago: int, views: int) -> None:
    session.add(SiteViewDay(day=_TODAY - timedelta(days=ago), views=views))
    await session.commit()


async def test_全站阅读统计__有记录(postgres_url: str, db_session: AsyncSession) -> None:
    await _day(db_session, 3, 5)
    await _day(db_session, 1, 2)
    await _day(db_session, 0, 100)  # today is not over

    answer = await _ask(postgres_url, "GET", "/overview?days=7")

    assert answer.status_code == 200, answer.text
    assert answer.json() == {
        "daily": [
            {"date": "2027-01-07", "views": 5},
            {"date": "2027-01-08", "views": 0},
            {"date": "2027-01-09", "views": 2},
        ],
        "since": "2027-01-07",
        "views": 7,
        "topPosts": [],
    }


@pytest.mark.parametrize(("query", "days"), [("", 30), ("?days=7", 7), ("?days=90", 90)])
async def test_全站阅读统计__有记录_范围之前的不计(
    postgres_url: str, db_session: AsyncSession, query: str, days: int
) -> None:
    await _day(db_session, 100, 9)

    answer = (await _ask(postgres_url, "GET", f"/overview{query}")).json()

    assert len(answer["daily"]) == days
    assert answer["daily"][0]["date"] == str(_TODAY - timedelta(days=days))
    assert answer["daily"][-1]["date"] == "2027-01-09"
    assert (answer["views"], answer["since"]) == (0, "2026-10-02")


async def _read(session: AsyncSession, post: Post, views: int) -> None:
    session.add(PostViewCount(post_id=post.id, views=views))
    await session.commit()


async def test_全站阅读统计__还没有记录(postgres_url: str, db_session: AsyncSession) -> None:
    # read before the totals of each day were kept
    post = await make_post(db_session, "a", published_at=_AT, title="文")
    await _read(db_session, post, 4)

    answer = await _ask(postgres_url, "GET", "/overview")

    assert answer.json() == {
        "daily": [],
        "since": None,
        "views": 0,
        "topPosts": [{"title": "文", "views": 4}],
    }


async def test_全站阅读统计__热门文章(postgres_url: str, db_session: AsyncSession) -> None:
    for number, views in enumerate([3, 9, 1, 7, 5, 8], start=1):
        post = await make_post(db_session, f"p{number}", published_at=_AT, title=f"文{number}")
        await _read(db_session, post, views)
    down = await make_post(db_session, "down", status="unpublished", published_at=_AT)
    await _read(db_session, down, 100)
    await make_post(db_session, "unread", published_at=_AT)

    answer = (await _ask(postgres_url, "GET", "/overview")).json()

    assert answer["topPosts"] == [
        {"title": title, "views": views}
        for title, views in [("文2", 9), ("文6", 8), ("文4", 7), ("文5", 5), ("文1", 3)]
    ]


@pytest.mark.parametrize("days", ["14", "0", "abc", ""])
async def test_全站阅读统计__范围不对(postgres_url: str, days: str) -> None:
    answer = await _ask(postgres_url, "GET", f"/overview?days={days}")

    assert answer.status_code == 400


async def test_全站阅读统计__开关关闭(postgres_url: str) -> None:
    app = _app(postgres_url, view_count_enabled=False)
    async with _console(postgres_url, app) as client:
        answers = await _answers(client, _bearer())

    # the other endpoints do not depend on it
    assert [a.status_code for a in answers] == [404, 200, 200, 200]


async def _react(
    session: AsyncSession, user_id: str, *, likes: list[Post], favorites: list[Post]
) -> None:
    session.add_all(PostLike(post_id=post.id, user_id=user_id) for post in likes)
    session.add_all(PostFavorite(post_id=post.id, user_id=user_id) for post in favorites)
    await session.commit()


async def _users(postgres_url: str, *ids: str) -> dict[str, Any]:
    answer = await _ask(postgres_url, "POST", "/users", {"ids": list(ids)})
    assert answer.status_code == 200, answer.text
    body: dict[str, Any] = answer.json()
    return body


def _counts(published: int, reactions: int) -> dict[str, int]:
    return {"publishedPosts": published, "likesAndFavorites": reactions}


async def test_一批账号的数字__作者与读者(postgres_url: str, db_session: AsyncSession) -> None:
    first = await make_post(db_session, "one", published_at=_AT, user_id=WRITER)
    # a record on a post taken down since still counts (D8)
    second = await make_post(
        db_session, "down", status="unpublished", published_at=_AT, user_id=WRITER_B
    )
    await make_post(db_session, "two", published_at=_AT, user_id=WRITER)
    await make_post(db_session, "draft", status="draft", published_at=None, user_id=WRITER)
    await _react(db_session, WRITER, likes=[first, second], favorites=[second])

    body = await _users(postgres_url, WRITER, STRANGER)

    assert body == {"users": {WRITER: _counts(2, 3), STRANGER: _counts(0, 0)}}


async def test_一批账号的数字__没有文章也没有点赞的账号各有一项(postgres_url: str) -> None:
    body = await _users(postgres_url, STRANGER, WRITER)

    assert body == {"users": {STRANGER: _counts(0, 0), WRITER: _counts(0, 0)}}


async def test_一批账号的数字__站长(postgres_url: str, db_session: AsyncSession) -> None:
    post = await make_post(db_session, "mine", published_at=_AT)
    await make_post(db_session, "draft", status="draft", published_at=None)
    await make_post(db_session, "other", published_at=_AT, user_id=WRITER)
    await _react(db_session, AUTHOR, likes=[post], favorites=[])

    body = await _users(postgres_url, AUTHOR)

    assert body == {"users": {AUTHOR: _counts(1, 1)}}


@pytest.mark.parametrize("marker", ["removed", "departed"])
async def test_一批账号的数字__作者与读者_标记值不是账号(
    postgres_url: str, db_session: AsyncSession, marker: str
) -> None:
    await make_post(db_session, "kept", published_at=_AT, user_id=marker)

    assert await _users(postgres_url, marker) == {"users": {marker: _counts(0, 0)}}
    detail = (await _ask(postgres_url, "POST", "/user", {"id": marker})).json()
    assert (detail["publishedPosts"], detail["published"]) == (0, [])


async def test_一批账号的数字__个数不对_上限之内(postgres_url: str) -> None:
    ids = [str(number) * 64 for number in range(10, 60)]

    assert len((await _users(postgres_url, *ids))["users"]) == 50


@pytest.mark.parametrize(
    "ids",
    [[], [str(number) for number in range(51)], [""], ["x" * 129], ["a\0b"], [1]],
    ids=["空", "51 个", "空串", "过长", "含 NUL", "不是字符串"],
)
async def test_一批账号的数字__个数不对(postgres_url: str, ids: list[object]) -> None:
    answer = await _ask(postgres_url, "POST", "/users", {"ids": ids})

    assert answer.status_code == 400


@pytest.mark.parametrize(
    "body",
    [{}, {"id": ""}, {"id": "x" * 129}, {"id": "a\0b"}],
    ids=["缺", "空串", "过长", "含 NUL"],
)
async def test_一个账号的详情__编号不对(postgres_url: str, body: dict[str, str]) -> None:
    answer = await _ask(postgres_url, "POST", "/user", body)

    assert answer.status_code == 400


@pytest.mark.parametrize(
    ("path", "content"), [("/users", b'{"ids": ["\\ud800"]}'), ("/user", b'{"id": "\\ud800"}')]
)
async def test_一个账号的详情__编号不对_单个代理项(
    postgres_url: str, path: str, content: bytes
) -> None:
    # written as an escape: the client cannot encode the character itself
    headers = {**_bearer(), "Content-Type": "application/json"}
    async with _console(postgres_url, _app(postgres_url)) as client:
        answer = await client.post(_BASE + path, content=content, headers=headers)

    assert answer.status_code == 400


async def test_一个账号的详情__作者详情(postgres_url: str, db_session: AsyncSession) -> None:
    await make_profile(db_session, "linyi", "林一", user_id=WRITER)
    older = await make_post(db_session, "older", published_at=_AT, user_id=WRITER)
    await make_post(db_session, "newer", published_at=_AT + timedelta(days=1), user_id=WRITER)
    await make_post(db_session, "draft", status="draft", published_at=None, user_id=WRITER)
    await _react(db_session, WRITER, likes=[older], favorites=[])

    answer = await _ask(postgres_url, "POST", "/user", {"id": WRITER})

    assert answer.status_code == 200, answer.text
    assert answer.json() == {
        "penName": "林一",
        "publishedPosts": 2,
        "likesAndFavorites": 1,
        "published": [{"at": "2026-12-02T08:00:00Z"}, {"at": "2026-12-01T08:00:00Z"}],
        "pending": [],
    }


async def _post_for_review(
    session: AsyncSession, slug: str, *, state: str | None, at: datetime, version: int = 1
) -> None:
    """A draft of WRITER's. `state` None: handed in once, and withdrawn or approved since, which
    leaves no review. `version` is the one handed in."""
    copy = PostWorkingCopy(
        user_id=WRITER, slug=slug, title=f"{slug}标题", summary="摘要", body_markdown="正文"
    )
    session.add(copy)
    await session.flush()
    if state:
        reason = "请注明出处" if state == "returned" else None
        session.add(
            PostReview(
                post_id=copy.id,
                user_id=WRITER,
                submission_id=uuid.uuid4(),
                state=state,
                version=version,
                submitted_at=at,
                reason=reason,
            )
        )
    await session.commit()


async def test_一个账号的详情__有等待审核的(postgres_url: str, db_session: AsyncSession) -> None:
    await add_writer(db_session, WRITER)
    await add_writer(db_session, WRITER_B)
    await _post_for_review(db_session, "first", state="pending", at=_AT)
    await _post_for_review(db_session, "second", state="pending", at=_AT + timedelta(days=2))
    await _post_for_review(db_session, "back", state="returned", at=_AT + timedelta(days=3))
    await _post_for_review(db_session, "gone", state=None, at=_AT)
    # written to since, by a way that missed the lock: the owner's list does not show it either
    await _post_for_review(db_session, "moved", state="pending", at=_AT, version=7)

    answer = await _ask(postgres_url, "POST", "/user", {"id": WRITER})
    other = await _ask(postgres_url, "POST", "/user", {"id": WRITER_B})
    owner = await _ask(postgres_url, "POST", "/user", {"id": AUTHOR})

    assert answer.status_code == 200, answer.text
    assert answer.json()["pending"] == [
        {"at": "2026-12-03T08:00:00Z"},
        {"at": "2026-12-01T08:00:00Z"},
    ]
    assert (other.json()["pending"], owner.json()["pending"]) == ([], [])
    for told in ("标题", "first", "second", "back", "请注明出处", WRITER):
        assert told not in answer.text


async def test_一个账号的详情__不在作者名单里(postgres_url: str, db_session: AsyncSession) -> None:
    await _post_for_review(db_session, "first", state="pending", at=_AT)

    off = await _ask(postgres_url, "POST", "/user", {"id": WRITER})
    await add_writer(db_session, WRITER)
    on = await _ask(postgres_url, "POST", "/user", {"id": WRITER})

    assert off.json()["pending"] == []
    assert on.json()["pending"] == [{"at": "2026-12-01T08:00:00Z"}]


async def test_一个账号的详情__作者详情_站长且至多50条(
    postgres_url: str, db_session: AsyncSession
) -> None:
    await make_profile(db_session, "curry", "站长笔名", user_id=None)
    for number in range(51):
        await make_post(db_session, f"p{number}", published_at=_AT + timedelta(days=number))

    answer = (await _ask(postgres_url, "POST", "/user", {"id": AUTHOR})).json()

    assert (answer["penName"], answer["publishedPosts"]) == ("站长笔名", 51)
    assert len(answer["published"]) == 50
    assert answer["published"][0] == {"at": "2027-01-20T08:00:00Z"}
    assert answer["published"][-1] == {"at": "2026-12-02T08:00:00Z"}


async def test_一个账号的详情__没有任何内容的账号(
    postgres_url: str, db_session: AsyncSession
) -> None:
    # the owner's profile and posts are stored under NULL and must not answer for anyone else
    await make_profile(db_session, "curry", "站长笔名", user_id=None)
    await make_post(db_session, "mine", published_at=_AT)

    answer = await _ask(postgres_url, "POST", "/user", {"id": STRANGER})

    assert answer.json() == {
        "penName": None,
        "publishedPosts": 0,
        "likesAndFavorites": 0,
        "published": [],
        "pending": [],
    }


async def test_收藏只有本人可见__站长只看到合计(
    postgres_url: str, db_session: AsyncSession
) -> None:
    liked = await make_post(db_session, "liked-slug", published_at=_AT, title="点赞的标题")
    kept = await make_post(db_session, "kept-slug", published_at=_AT, title="收藏的标题")
    await _react(db_session, WRITER, likes=[liked], favorites=[kept])

    one = await _ask(postgres_url, "POST", "/user", {"id": WRITER})
    many = await _ask(postgres_url, "POST", "/users", {"ids": [WRITER]})

    assert many.json() == {"users": {WRITER: _counts(0, 2)}}
    assert one.json()["likesAndFavorites"] == 2
    for told in (one.text, many.text):
        for which in ("liked-slug", "kept-slug", "点赞的标题", "收藏的标题", str(kept.id)):
            assert which not in told


async def _todo(postgres_url: str) -> dict[str, Any]:
    answer = await _ask(postgres_url, "GET", "/todo")
    assert answer.status_code == 200, answer.text
    body: dict[str, Any] = answer.json()
    return body


async def test_总后台读等待审核的内容__有等待审核的文章(
    postgres_url: str, db_session: AsyncSession
) -> None:
    await add_writer(db_session, WRITER)
    await add_writer(db_session, WRITER_B)
    await make_profile(db_session, "yi", "乙的笔名", user_id=WRITER_B, bio="乙的简介")
    # the owner's profile has no account either, and must not stand in for a missing one
    await make_profile(db_session, "curry", "站长笔名", user_id=None)
    published = await make_post(db_session, "edited", published_at=_AT, user_id=WRITER_B)
    copy = PostWorkingCopy(
        id=published.id,
        user_id=WRITER_B,
        slug="edited",
        title=" 改过的 ",
        summary="摘要甲",
        body_markdown="正文甲",
    )
    db_session.add(copy)
    await db_session.flush()
    later = PostReview(
        post_id=copy.id,
        user_id=WRITER_B,
        submission_id=uuid.uuid4(),
        state="pending",
        version=1,
        submitted_at=_AT + timedelta(hours=1),
    )
    db_session.add(later)
    await db_session.commit()
    await _post_for_review(db_session, "new", state="pending", at=_AT)
    await _post_for_review(db_session, "draft", state=None, at=_AT)
    await _post_for_review(db_session, "back", state="returned", at=_AT)
    await _post_for_review(db_session, "moved", state="pending", at=_AT, version=7)
    first = await db_session.scalar(
        select(PostReview.submission_id)
        .join(PostWorkingCopy, PostWorkingCopy.id == PostReview.post_id)
        .where(PostWorkingCopy.slug == "new")
    )

    answer = await _ask(postgres_url, "GET", "/todo")

    assert answer.status_code == 200, answer.text
    assert answer.json() == {
        "posts": [
            {
                "id": str(first),
                "title": "new标题",
                "penName": "未署名",
                "submittedAt": "2026-12-01T08:00:00Z",
                "isUpdate": False,
            },
            {
                "id": str(later.submission_id),
                "title": "改过的",
                "penName": "乙的笔名",
                "submittedAt": "2026-12-01T09:00:00Z",
                "isUpdate": True,
            },
        ],
        "postsTotal": 2,
        "profiles": [],
        "profilesTotal": 0,
    }
    for told in (WRITER, WRITER_B, "摘要", "正文", "乙的简介"):
        assert told not in answer.text


async def test_总后台读等待审核的内容__没有等待审核的(postgres_url: str) -> None:
    assert await _todo(postgres_url) == {
        "posts": [],
        "postsTotal": 0,
        "profiles": [],
        "profilesTotal": 0,
    }


async def test_总后台读等待审核的内容__超过50篇(
    postgres_url: str, db_session: AsyncSession
) -> None:
    await add_writer(db_session, WRITER)
    for number in reversed(range(51)):  # stored newest first, listed oldest first
        at = _AT + timedelta(minutes=number)
        await _post_for_review(db_session, f"p{number}", state="pending", at=at)

    body = await _todo(postgres_url)

    assert [post["title"] for post in body["posts"]] == [f"p{n}标题" for n in range(50)]
    assert body["postsTotal"] == 51


async def _proposes(
    session: AsyncSession, handle: str, name: str, new_name: str, *, user_id: str, at: datetime
) -> None:
    """A writer whose new name, and a new bio, wait for the site owner."""
    await add_writer(session, user_id)
    await make_profile(session, handle, name, user_id=user_id, bio=f"{handle}的简介")
    await session.execute(
        update(AuthorProfile)
        .where(AuthorProfile.handle == handle)
        .values(proposed_name=new_name, proposed_bio=f"{handle}的新简介", proposed_at=at)
    )
    await session.commit()


async def test_总后台读等待审核的内容__有等待审核的资料(
    postgres_url: str, db_session: AsyncSession
) -> None:
    # stored later first; the second one changes only the bio
    await _proposes(db_session, "yi", "王五", "王五", user_id=WRITER_B, at=_AT + timedelta(hours=1))
    await _proposes(db_session, "jia", "林一", "林二", user_id=WRITER, at=_AT)

    answer = await _ask(postgres_url, "GET", "/todo")

    assert answer.status_code == 200, answer.text
    assert answer.json() == {
        "posts": [],
        "postsTotal": 0,
        "profiles": [
            {"penName": "林一", "proposedPenName": "林二", "submittedAt": "2026-12-01T08:00:00Z"},
            {"penName": "王五", "proposedPenName": "王五", "submittedAt": "2026-12-01T09:00:00Z"},
        ],
        "profilesTotal": 2,
    }
    for told in (WRITER, WRITER_B, "简介"):
        assert told not in answer.text


async def test_总后台读等待审核的内容__超过50份资料(
    postgres_url: str, db_session: AsyncSession
) -> None:
    for number in reversed(range(51)):  # stored newest first, listed oldest first
        at = _AT + timedelta(minutes=number)
        await _proposes(
            db_session, f"w{number}", f"旧{number}", f"新{number}", user_id=f"w{number}", at=at
        )

    body = await _todo(postgres_url)

    assert [item["proposedPenName"] for item in body["profiles"]] == [f"新{n}" for n in range(50)]
    assert body["profilesTotal"] == 51


async def test_总后台读等待审核的内容__拿错凭证(postgres_url: str) -> None:
    async with _console(postgres_url, _app(postgres_url)) as client:
        answer = await client.get(f"{_BASE}/todo", headers={"Cookie": f"cx_access={token()}"})

    assert answer.status_code == 401
    assert answer.json()["code"] == "unauthenticated"

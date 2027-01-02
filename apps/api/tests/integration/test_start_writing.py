"""A signed-in reader starts writing: who may, what is kept of them, and how many. The races are
forced, against real PostgreSQL."""

from __future__ import annotations

import asyncio
import json
import uuid
from collections.abc import AsyncIterator
from datetime import UTC, datetime, timedelta
from typing import Any

import httpx
import pytest
from fastapi import FastAPI
from fastapi.responses import JSONResponse
from sqlalchemy import func, select, text
from sqlalchemy.ext.asyncio import AsyncSession

from app.content.author_data.models import RetiredHandle
from app.content.author_data.service import remove_author
from app.content.models import PostWorkingCopy
from app.core.quota import KeyedWindowCounter, lock_quota
from app.core.readers import lock_account
from app.core.readers.models import DeletedAccount
from app.core.writers import AuthorAccount, WritingStop
from tests.integration.admin_client import (
    AUTHOR,
    SITE,
    STRANGER,
    WRITER,
    WRITER_B,
    admin_client,
    build_app,
    same_app_client,
    token,
)
from tests.integration.author_content import seed_writer, stored_rows, working_copy
from tests.integration.overlap import overlapped
from tests.integration.posts_factory import make_post, make_profile
from tests.integration.test_admin_access import _assert_refused

_START = "/api/v1/me/writing"
_OPEN = "/api/v1/open-writing"
_POSTS = "/api/v1/admin/posts"
_LEAVE = "/api/v1/admin/my-data/leave"
_VERSION = "2027-01-01"
_NOW = datetime(2027, 1, 5, 6, 3, 22, tzinfo=UTC)
_FORM = {
    "name": "林一",
    "handle": "linyi",
    "bio": "写工具",
    "guidelinesVersion": _VERSION,
    "agreed": True,
}
_PROFILE = {
    "handle": "linyi",
    "name": "林一",
    "bio": "写工具",
    # nothing of a newcomer is public, and nothing waits (add-profile-review)
    "proposal": None,
    "isPublic": False,
    "awaitsFirstPost": True,
}
_PLACES = 200


@pytest.fixture
def app(postgres_url: str) -> FastAPI:
    app = build_app(postgres_url, open_writing=True)
    app.state.clock = lambda: _NOW
    return app


@pytest.fixture
async def client(app: FastAPI, postgres_url: str) -> AsyncIterator[httpx.AsyncClient]:
    """WRITER, signed in without the second factor, who has not started yet."""
    async with admin_client(postgres_url, app=app, sub=WRITER, mfa=False) as client:
        yield client


def _as(sub: str, *, mfa: bool = False) -> dict[str, str]:
    return {"Cookie": f"cx_access={token(sub=sub, mfa=mfa)}"}


async def _start(
    client: httpx.AsyncClient, sub: str = WRITER, *, mfa: bool = False, **changes: Any
) -> httpx.Response:
    return await client.post(_START, json={**_FORM, **changes}, headers=_as(sub, mfa=mfa))


async def _leave(client: httpx.AsyncClient) -> None:
    left = await client.post(_LEAVE, json={"keepPublished": False, "confirm": True})
    assert left.status_code == 204, left.text


async def _add_writers(session: AsyncSession, count: int) -> None:
    session.add_all(AuthorAccount(user_id=f"other-{n}") for n in range(count))
    await session.commit()


async def _count(session: AsyncSession) -> int:
    count = await session.scalar(select(func.count()).select_from(AuthorAccount))
    await session.rollback()
    return count or 0


def _field_errors(response: httpx.Response) -> list[tuple[str, str]]:
    assert response.status_code == 400, response.text
    assert response.json()["code"] == "validation_failed"
    return [(error["field"], error["code"]) for error in response.json()["errors"]]


# -- the switch --


@pytest.mark.parametrize("missing", ["开放写作", "作者资料", "站长"])
async def test_开放写作开关__缺一个条件就当没有这个功能(
    postgres_url: str, db_session: AsyncSession, monkeypatch: pytest.MonkeyPatch, missing: str
) -> None:
    app = build_app(postgres_url, open_writing=True)
    settings = app.state.settings
    if missing == "开放写作":
        settings.open_writing_enabled = False
    elif missing == "作者资料":
        settings.author_profiles_enabled = False
    else:
        settings.author_account_id = None
    before = await stored_rows(db_session)

    def forbidden(*_: object, **__: object) -> None:
        raise AssertionError("looked at the caller or the database")

    async with admin_client(postgres_url, app=app, cookie=None) as anyone:
        unknown = await anyone.get("/api/v1/me/nothing")
        monkeypatch.setattr(app.state.token_verifier, "verify", forbidden)
        monkeypatch.setattr(app.state, "session_factory", forbidden)
        callers: list[dict[str, str]] = [{}, _as(AUTHOR, mfa=True), _as(AUTHOR), _as(WRITER)]
        answers = [await anyone.post(_START, json=_FORM, headers=who) for who in callers]
        answers.append(
            await anyone.post(_START, content=b"{", headers={"Origin": "https://x.test"})
        )
        answers.append(await anyone.get(_OPEN))
        monkeypatch.undo()

    for answer in answers:
        # to the letter what an address that was never there says
        assert (answer.status_code, answer.content) == (404, unknown.content)
    assert await stored_rows(db_session) == before


_METHODS = ("GET", "HEAD", "POST", "PUT", "PATCH", "DELETE", "OPTIONS")


def _whole(response: httpx.Response) -> tuple[int, bytes, list[tuple[str, str]]]:
    return response.status_code, response.content, sorted(response.headers.multi_items())


async def test_开放写作开关__关着时换什么方法都和不存在的地址一样(postgres_url: str) -> None:
    app = build_app(postgres_url, open_writing=False)

    async with admin_client(postgres_url, app=app, sub=WRITER) as anyone:
        for address in (_START, _OPEN):
            # never there, under the same prefix: what is added to every answer there is the same
            nowhere = address.rsplit("/", 1)[0] + "/nothing"
            for method in _METHODS:
                answer = await anyone.request(method, address)
                unknown = await anyone.request(method, nowhere)

                assert unknown.status_code == 404
                assert _whole(answer) == _whole(unknown), (method, address)


async def test_开放写作开关__开着时方法不对仍是405(client: httpx.AsyncClient) -> None:
    wrong = [await client.get(_START), await client.post(_OPEN)]

    assert [answer.status_code for answer in wrong] == [405, 405]


async def test_开放写作开关__公开接口给出守则版本且不查数据库(
    client: httpx.AsyncClient, app: FastAPI, monkeypatch: pytest.MonkeyPatch
) -> None:
    def forbidden() -> None:
        raise AssertionError("asked the database")

    with monkeypatch.context() as patched:
        patched.setattr(app.state, "session_factory", forbidden)
        async with same_app_client(app, sub=None) as visitor:
            first = await visitor.get(_OPEN)
            again = await visitor.get(_OPEN, headers={"If-None-Match": first.headers["etag"]})

    assert (first.status_code, first.json()) == (200, {"guidelinesVersion": _VERSION})
    assert first.headers["cache-control"] == "no-cache"
    assert again.status_code == 304


# -- starting --


async def test_开始写作__成功(client: httpx.AsyncClient, db_session: AsyncSession) -> None:
    before = datetime.now(UTC) - timedelta(minutes=5)

    started = await _start(client, name="  林  一 ", bio=" 写工具 ")
    draft = await client.post(_POSTS, json={"id": str(uuid.uuid4()), "title": "第一篇"})

    assert (started.status_code, started.json()) == (201, {**_PROFILE, "name": "林 一"})
    assert started.headers["cache-control"] == "private, no-store"
    assert draft.status_code == 201, draft.text
    rows = await stored_rows(db_session)
    (writer,) = rows["authors"]
    assert (writer["user_id"], writer["guidelines_version"]) == (WRITER, _VERSION)
    assert before < writer["created_at"] == writer["updated_at"]
    # in these tables and no other: no reader's row is made on the way
    assert {name for name, kept in rows.items() if WRITER in repr(kept)} == {
        "authors",
        "author_profiles",
        "post_working_copies",
    }


async def test_开始写作__简介可空(client: httpx.AsyncClient) -> None:
    started = await _start(client, bio="")

    assert (started.status_code, started.json()["bio"]) == (201, "")


@pytest.mark.parametrize(
    ("changes", "errors"),
    [
        ({"handle": "curry"}, [("handle", "handle_taken")]),
        ({"handle": "gone"}, [("handle", "handle_retired")]),
        ({"handle": "a"}, [("handle", "handle_invalid")]),
        ({"handle": "a" * 31}, [("handle", "handle_invalid")]),
        ({"handle": "Linyi"}, [("handle", "handle_invalid")]),
        ({"handle": "lin_yi"}, [("handle", "handle_invalid")]),
        ({"handle": "林一"}, [("handle", "handle_invalid")]),
        ({"handle": "linyi\n"}, [("handle", "handle_invalid")]),
        ({"handle": "lin\x00yi"}, [("handle", "handle_invalid")]),
        ({"name": ""}, [("name", "name_length")]),
        ({"name": "Former author"}, [("name", "name_reserved")]),
        ({"name": "已注销的作者 · former AUTHOR"}, [("name", "name_reserved")]),
        ({"name": "未署名 · Unsigned"}, [("name", "name_reserved")]),
        ({"name": "CURRY"}, [("name", "name_reserved")]),
        ({"name": "a\u200bb"}, [("name", "name_invalid")]),
        ({"bio": "介" * 101}, [("bio", "bio_length")]),
        ({"agreed": False}, [("agreed", "agreement_required")]),
        (
            {"name": "", "handle": "", "bio": "a\nb", "agreed": False},
            [
                ("name", "name_length"),
                ("handle", "handle_invalid"),
                ("bio", "bio_invalid"),
                ("agreed", "agreement_required"),
            ],
        ),
        (
            {"name": "CURRY", "handle": "curry", "agreed": False},
            [
                ("name", "name_reserved"),
                ("handle", "handle_taken"),
                ("agreed", "agreement_required"),
            ],
        ),
        (
            {"name": "CURRY", "handle": "gone"},
            [("name", "name_reserved"), ("handle", "handle_retired")],
        ),
    ],
)
async def test_开始写作__不合格(
    client: httpx.AsyncClient,
    db_session: AsyncSession,
    changes: dict[str, Any],
    errors: list[tuple[str, str]],
) -> None:
    await make_profile(db_session, "curry", "curry", user_id=None)
    db_session.add(RetiredHandle(handle="gone"))
    await db_session.commit()
    before = await stored_rows(db_session)

    refused = await _start(client, **changes)

    assert _field_errors(refused) == errors
    assert await stored_rows(db_session) == before
    # only what really starts is counted: three refusals more leave all three
    for _ in range(3):
        await _start(client, **changes)
    assert (await _start(client)).status_code == 201


@pytest.mark.parametrize("handle", ["ab", "a" * 30, "0-9"])
async def test_开始写作__主页地址的长度与字符(client: httpx.AsyncClient, handle: str) -> None:
    assert (await _start(client, handle=handle)).json()["handle"] == handle


def test_开始写作__接口形状(app: FastAPI) -> None:
    spec = app.openapi()
    sent = spec["components"]["schemas"]["StartInput"]
    start = spec["paths"][_START]["post"]
    profile = {"$ref": "#/components/schemas/OwnProfile"}

    assert {name: field["type"] for name, field in sent["properties"].items()} == {
        "name": "string",
        "handle": "string",
        "bio": "string",
        "guidelinesVersion": "string",
        "agreed": "boolean",
    }
    assert set(sent["required"]) == set(sent["properties"])
    assert sent["additionalProperties"] is False
    for status in ("200", "201"):
        assert start["responses"][status]["content"]["application/json"]["schema"] == profile
    refusals = {"400", "401", "403", "404", "408", "409", "413", "429", "503"}
    assert refusals == set(start["responses"]) - {"200", "201"}
    opened = spec["paths"][_OPEN]["get"]["responses"]
    assert set(opened) == {"200", "404"}


@pytest.mark.parametrize("changed", [*_FORM, "userId"])
async def test_开始写作__五项都必填且不收别的(
    client: httpx.AsyncClient, db_session: AsyncSession, changed: str
) -> None:
    body = {key: value for key, value in _FORM.items() if key != changed}
    if changed not in _FORM:
        body[changed] = STRANGER

    refused = await client.post(_START, json=body)

    # a field that is not there to take is named by where it was, never by what it was called
    expected = ("body", "invalid_format") if changed not in _FORM else (changed, "required")
    assert _field_errors(refused) == [expected]
    assert WRITER not in repr(await stored_rows(db_session))


@pytest.mark.parametrize(
    ("content", "errors"),
    [
        (json.dumps({**_FORM, "name": 1}), [("name", "invalid_format")]),
        (json.dumps({**_FORM, "agreed": "perhaps"}), [("agreed", "invalid_format")]),
        (
            json.dumps({**_FORM, "guidelinesVersion": None}),
            [("guidelinesVersion", "invalid_format")],
        ),
        (json.dumps([_FORM]), [("body", "invalid_format")]),
        ("{", [("body", "invalid_format")]),
        (b"\xff\xfe\x00", [("body", "invalid_format")]),
        ("", [("body", "required")]),
    ],
    ids=["数字当文字", "不是布尔", "空值", "数组", "半个JSON", "不是UTF-8", "没有内容"],
)
async def test_开始写作__类型不对或读不出来也指出字段(
    client: httpx.AsyncClient, content: str | bytes, errors: list[tuple[str, str]]
) -> None:
    refused = await client.post(
        _START, content=content, headers={"Content-Type": "application/json"}
    )

    assert _field_errors(refused) == errors


@pytest.mark.parametrize(
    ("address", "message"),
    [
        ("/api/v1/me/favorites?page=0", "query.page: Input should be greater than or equal to 1"),
        (
            "/api/v1/me/favorites?page_size=x",
            "query.page_size: Input should be a valid integer, "
            "unable to parse string as an integer",
        ),
    ],
)
async def test_开始写作__其他读者接口的400逐字不变(
    client: httpx.AsyncClient, app: FastAPI, address: str, message: str
) -> None:
    app.state.settings.reactions_enabled = True

    refused = await client.get(address)

    assert refused.status_code == 400
    assert (
        refused.content
        == JSONResponse(
            {
                "type": "about:blank",
                "title": "Bad Request",
                "status": 400,
                "detail": message,
                "statusCode": 400,
                "message": [message],
                "error": "Bad Request",
            }
        ).body
    )


# -- how often --


async def test_写请求的频率上限__开始写作超过上限(
    client: httpx.AsyncClient, db_session: AsyncSession
) -> None:
    # refused for the fields, for a missing one and for what cannot be read: all are writes
    bodies = [
        json.dumps({**_FORM, "name": ""}),
        json.dumps({"name": "林一"}),
        "{",
    ]
    tried = [await client.post(_START, content=bodies[n % 3]) for n in range(120)]
    before = await stored_rows(db_session)

    # both locks a start would take are held here: the refusal must come before either
    await lock_account(db_session, WRITER)
    await lock_quota(db_session, "writers")
    refused = await asyncio.wait_for(_start(client), 10)
    await db_session.rollback()

    assert {response.status_code for response in tried} == {400}
    _assert_refused(refused, 429, "too_fast")
    assert refused.headers["retry-after"] == "60"
    assert await stored_rows(db_session) == before


async def test_写请求的频率上限__开始写作时站长不受限(client: httpx.AsyncClient) -> None:
    tried = [await _start(client, AUTHOR, mfa=True) for _ in range(121)]

    assert {(r.status_code, r.json()["code"]) for r in tried} == {(409, "owner_writes")}


async def test_写请求的频率上限__开始写作与写作接口一起计(
    client: httpx.AsyncClient, app: FastAPI, db_session: AsyncSession
) -> None:
    await seed_writer(db_session)
    app.state.write_rate = KeyedWindowCounter(1, 60)

    written = await client.post(_POSTS, json={"id": str(uuid.uuid4())})
    refused = await _start(client)

    assert written.status_code == 201, written.text
    _assert_refused(refused, 429, "too_fast")


@pytest.mark.parametrize("listed", [False, True], ids=["不在名单", "名单里碰巧有他"])
@pytest.mark.parametrize("mfa", [True, False], ids=["有两步验证", "没有两步验证"])
async def test_开始写作__站长打开开始写作页(
    client: httpx.AsyncClient, db_session: AsyncSession, mfa: bool, listed: bool
) -> None:
    if listed:
        db_session.add(AuthorAccount(user_id=AUTHOR))
        await db_session.commit()
    before = await stored_rows(db_session)

    refused = [
        await _start(client, AUTHOR, mfa=mfa),
        # whatever was sent: the owner has no form to fill in
        await client.post(_START, json={}, headers=_as(AUTHOR, mfa=mfa)),
        await _start(client, AUTHOR, mfa=mfa, guidelinesVersion="2020-01-01"),
    ]

    for response in refused:
        _assert_refused(response, 409, "owner_writes")
    after = await stored_rows(db_session)
    assert after == before
    assert (AUTHOR in repr(after)) is listed


async def test_开始写作__守则刚更新(client: httpx.AsyncClient, db_session: AsyncSession) -> None:
    refused = await _start(client, guidelinesVersion="2026-12-31")

    _assert_refused(refused, 409, "guidelines_changed")
    assert WRITER not in repr(await stored_rows(db_session))


async def test_开始写作__重复提交回到已有的资料(
    client: httpx.AsyncClient, app: FastAPI, db_session: AsyncSession
) -> None:
    assert (await _start(client)).status_code == 201
    before = await stored_rows(db_session)

    # another tab, which still has other text and the version of before
    again = [
        await _start(client),
        await _start(client, name="别的", handle="other", guidelinesVersion="2026-12-31"),
        *[await _start(client, name="") for _ in range(3)],
    ]

    assert [(r.status_code, r.json()) for r in again] == [(200, _PROFILE)] * 5
    assert await stored_rows(db_session) == before


async def test_开始写作__重复与同时提交(
    client: httpx.AsyncClient, db_session: AsyncSession
) -> None:
    # the first is held before it is listed
    answers = await overlapped(db_session, _start(client), _start(client), table="authors")
    later = await _start(client)

    assert [r.status_code for r in (*answers, later)] == [201, 200, 200]
    assert [r.json() for r in (*answers, later)] == [_PROFILE] * 3
    rows = await stored_rows(db_session)
    # the site owner's profile, which the migrations make, is there when this test runs first
    made = [[row["user_id"] for row in rows[table]] for table in ("authors", "author_profiles")]
    assert [owners.count(WRITER) for owners in made] == [1, 1]


async def test_开始写作__两人同时用同一个主页地址(
    client: httpx.AsyncClient, db_session: AsyncSession
) -> None:
    won, lost = await overlapped(
        db_session, _start(client), _start(client, STRANGER, name="乙"), table="authors"
    )

    assert won.status_code == 201, won.text
    assert _field_errors(lost) == [("handle", "handle_taken")]
    assert STRANGER not in repr(await stored_rows(db_session))


async def test_开始写作__主页地址与退出同时发生时不重新分出去(
    client: httpx.AsyncClient, app: FastAPI, db_session: AsyncSession
) -> None:
    await seed_writer(db_session)
    # only an address readers have seen is kept from others (update-author-data-for-review)
    await make_post(db_session, "mine", published_at=_NOW, user_id=WRITER)
    waiting = text("SELECT count(*) FROM pg_locks WHERE NOT granted")

    async with app.state.session_factory() as leaving:
        # all of a leaving but its commit: the address is free and retired, and nobody sees it yet
        await remove_author(leaving, WRITER, keep_published=False)
        asking = asyncio.ensure_future(_start(client, STRANGER, name="乙"))
        for _ in range(1000):  # about ten seconds
            if asking.done() or (await db_session.execute(waiting)).scalar_one():
                break
            await asyncio.sleep(0.01)
        went_ahead = asking.done()
        await leaving.commit()
    refused = await asking

    assert not went_ahead
    assert _field_errors(refused) == [("handle", "handle_retired")]
    rows = await stored_rows(db_session)
    assert STRANGER not in repr(rows)
    assert [row["handle"] for row in rows["retired_handles"]] == ["linyi"]


# -- who may not --


@pytest.mark.parametrize(
    ("cookie", "origin", "refusal"),
    [
        (None, SITE, (401, "unauthenticated")),
        ("not-a-token", SITE, (401, "unauthenticated")),
        (..., "https://curryxu.com", (403, "origin_not_allowed")),
        (..., None, (403, "origin_not_allowed")),
    ],
    ids=["未登录", "坏令牌", "别的来源", "没有来源"],
)
async def test_开始写作__未登录或来源不对(
    postgres_url: str,
    db_session: AsyncSession,
    app: FastAPI,
    cookie: Any,
    origin: str | None,
    refusal: tuple[int, str],
) -> None:
    async with admin_client(
        postgres_url, app=app, sub=WRITER, cookie=cookie, origin=origin
    ) as caller:
        refused = await caller.post(_START, json=_FORM)

    _assert_refused(refused, *refusal)
    assert WRITER not in repr(await stored_rows(db_session))


async def test_开始写作与注销同时发生__注销后用旧登录(
    client: httpx.AsyncClient, app: FastAPI, db_session: AsyncSession
) -> None:
    # stamped by the app's clock: one with the real time may be purged as old at startup
    db_session.add(DeletedAccount(user_id=WRITER, created_at=_NOW))
    await db_session.commit()
    before = await stored_rows(db_session)

    app.state.write_rate = KeyedWindowCounter(1, 60)

    refused = await _start(client)

    _assert_refused(refused, 401, "unauthenticated")
    assert await stored_rows(db_session) == before
    # an account that is gone is not counted either
    assert app.state.write_rate.wait(WRITER, _NOW) == 0


@pytest.mark.parametrize("listed", [True, False], ids=["没退出", "已退出"])
async def test_停写的人不能重新开始__退出后再来(
    client: httpx.AsyncClient, db_session: AsyncSession, listed: bool
) -> None:
    await seed_writer(db_session)
    db_session.add(WritingStop(user_id=WRITER, stopped_at=_NOW))
    await db_session.commit()
    if not listed:
        await _leave(client)
    before = await stored_rows(db_session)

    # the stop is told first, whatever else is wrong
    refused = [await _start(client), await _start(client, guidelinesVersion="2026-12-31", name="")]

    for response in refused:
        _assert_refused(response, 403, "writing_stopped")
        assert response.json()["params"] == {
            "stoppedAt": int(_NOW.timestamp()),
            "canLeave": int(listed),
        }
    assert await stored_rows(db_session) == before


@pytest.mark.parametrize("marker", ["removed", "departed"])
async def test_开始写作__编号恰为内部标记的令牌没有权限(
    client: httpx.AsyncClient, db_session: AsyncSession, marker: str
) -> None:
    """What authors who left have left behind is kept under these."""
    db_session.add(working_copy(marker))
    await db_session.commit()
    before = await stored_rows(db_session)
    (kept,) = before["post_working_copies"]

    started = await _start(client, marker, mfa=True)
    # and so the guard never finds it listed
    guarded = [
        await client.get(path, headers=_as(marker, mfa=True))
        for path in (_POSTS, f"{_POSTS}/{kept['id']}", "/api/v1/admin/my-data")
    ]
    written = await client.post(
        _POSTS, json={"id": str(uuid.uuid4()), "title": "题"}, headers=_as(marker, mfa=True)
    )

    _assert_refused(started, 403, "not_author")
    for response in (*guarded, written):
        _assert_refused(response, 403, "not_started")
    assert await stored_rows(db_session) == before


# -- only looking --


async def test_只看不存__打开又离开(client: httpx.AsyncClient, db_session: AsyncSession) -> None:
    before = await stored_rows(db_session)

    # what the four pages ask for
    answers = [
        await client.get(path)
        for path in (
            _OPEN,
            _POSTS,
            f"{_POSTS}/{uuid.uuid4()}",
            "/api/v1/admin/profile",
            "/api/v1/admin/my-data",
        )
    ]

    assert [answer.status_code for answer in answers] == [200, 403, 403, 403, 403]
    after = await stored_rows(db_session)
    assert after == before
    assert WRITER not in repr(after)


async def test_只看不存__没成功的提交(client: httpx.AsyncClient, db_session: AsyncSession) -> None:
    refused = await _start(client, name="")

    assert _field_errors(refused) == [("name", "name_length")]
    assert WRITER not in repr(await stored_rows(db_session))


# -- places --


async def test_写作账号名额__最后一个名额(
    client: httpx.AsyncClient, db_session: AsyncSession
) -> None:
    await _add_writers(db_session, _PLACES - 1)

    # the first has counted, and is held before it is listed
    won, lost = await overlapped(
        db_session,
        _start(client),
        _start(client, WRITER_B, name="乙", handle="yi"),
        table="authors",
    )

    assert won.status_code == 201, won.text
    _assert_refused(lost, 409, "writers_full")
    assert await _count(db_session) == _PLACES
    assert WRITER_B not in repr(await stored_rows(db_session))


async def test_写作账号名额__满了不影响已开始的人_有人退出后又能开始(
    client: httpx.AsyncClient, db_session: AsyncSession
) -> None:
    await _add_writers(db_session, _PLACES - 1)
    assert (await _start(client)).status_code == 201
    other: dict[str, Any] = {"name": "乙", "handle": "yi"}

    full = await _start(client, STRANGER, **other)
    again = await _start(client)
    draft = await client.post(_POSTS, json={"id": str(uuid.uuid4()), "title": "照常"})
    await _leave(client)
    after = await _start(client, STRANGER, **other)

    _assert_refused(full, 409, "writers_full")
    assert again.status_code == 200
    assert draft.status_code == 201, draft.text
    assert after.status_code == 201, after.text
    assert await _count(db_session) == _PLACES


async def test_写作账号名额__站长不计(client: httpx.AsyncClient, db_session: AsyncSession) -> None:
    await make_profile(db_session, "curry", "curry", user_id=None)
    db_session.add(PostWorkingCopy(title="站长的"))
    await db_session.commit()
    await _add_writers(db_session, _PLACES - 1)

    assert (await _start(client)).status_code == 201


async def test_写作账号名额__反复退出再开始(
    client: httpx.AsyncClient, app: FastAPI, db_session: AsyncSession
) -> None:
    for n in range(3):
        app.state.clock = lambda hours=n: _NOW + timedelta(hours=hours)
        # an address is not given out twice, not even to who had it
        assert (await _start(client, handle=f"linyi-{n}")).status_code == 201
        await _leave(client)
    before = await stored_rows(db_session)

    refused = await _start(client, handle="linyi-3")
    other = await _start(client, STRANGER, name="乙", handle="yi")
    app.state.clock = lambda: _NOW + timedelta(hours=24)
    later = await _start(client, handle="linyi-3")

    _assert_refused(refused, 429, "start_limit")
    # from the first of the three
    assert refused.headers["retry-after"] == str(22 * 3600)
    assert refused.json()["retryAfterSeconds"] == 22 * 3600
    assert WRITER not in repr(before)
    assert other.status_code == 201, other.text
    assert later.status_code == 201, later.text


async def test_写作账号名额__没能提交的不计次数(
    client: httpx.AsyncClient, app: FastAPI, db_session: AsyncSession
) -> None:
    """The database itself refuses the commit."""
    await db_session.execute(
        text(
            "CREATE FUNCTION refuse_commit() RETURNS trigger LANGUAGE plpgsql AS "
            "$$ BEGIN RAISE EXCEPTION 'refused'; END $$"
        )
    )
    await db_session.execute(
        text(
            "CREATE CONSTRAINT TRIGGER refuse_commit AFTER INSERT ON authors "
            "DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION refuse_commit()"
        )
    )
    await db_session.commit()
    try:
        failed = [await _start(client) for _ in range(3)]
    finally:
        await db_session.execute(text("DROP FUNCTION refuse_commit() CASCADE"))
        await db_session.commit()

    assert [response.status_code for response in failed] == [500] * 3
    assert app.state.start_rate.wait(WRITER, _NOW) == 0
    assert (await _start(client)).status_code == 201


def test_写作账号名额__计数器的上限与清理(app: FastAPI) -> None:
    rate = app.state.start_rate

    assert (rate.limit, rate.window_seconds) == (3, 86400)
    assert any(counter is rate for counter in app.state.account_counters)

"""A signed-in reader starts writing: who may, what is kept of them, and how many. The races are
forced, against real PostgreSQL."""

from __future__ import annotations

from collections.abc import AsyncIterator
from datetime import UTC, datetime
from typing import Any

import httpx
import pytest
from fastapi import FastAPI
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.readers.models import DeletedAccount
from app.core.writers import AuthorAccount
from tests.integration.admin_client import (
    AUTHOR,
    SITE,
    STRANGER,
    WRITER,
    admin_client,
    build_app,
    same_app_client,
    token,
)
from tests.integration.author_content import stored_rows
from tests.integration.test_admin_access import _assert_refused

_START = "/api/v1/me/writing"
_OPEN = "/api/v1/open-writing"
_VERSION = "2027-01-01"
_NOW = datetime(2027, 1, 5, 6, 3, 22, tzinfo=UTC)
_FORM = {
    "name": "林一",
    "handle": "linyi",
    "bio": "写工具",
    "guidelinesVersion": _VERSION,
    "agreed": True,
}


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

    assert refused.status_code == 400, refused.text
    assert WRITER not in repr(await stored_rows(db_session))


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
    client: httpx.AsyncClient, db_session: AsyncSession
) -> None:
    db_session.add(DeletedAccount(user_id=WRITER))
    await db_session.commit()
    before = await stored_rows(db_session)

    refused = await _start(client)

    _assert_refused(refused, 401, "unauthenticated")
    assert await stored_rows(db_session) == before


async def test_开始写作__暂时的_还没有处理时答503且不写(
    client: httpx.AsyncClient, db_session: AsyncSession
) -> None:
    """TEMPORARY: goes when the request is really handled."""
    before = await stored_rows(db_session)

    assert (await _start(client)).status_code == 503
    assert await stored_rows(db_session) == before

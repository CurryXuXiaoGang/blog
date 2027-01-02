"""Who may do what once anybody may start writing: the table「谁能做什么」of add-open-writing's
design, cell by cell and over every route of the authoring API.

What starting to write itself answers belongs to its own tests. A stop is put into the database
here as the site owner's console will leave it.
"""

from __future__ import annotations

import uuid
from dataclasses import dataclass
from datetime import UTC, datetime
from typing import Any

import httpx
import pytest
from fastapi import FastAPI
from sqlalchemy import delete
from sqlalchemy.ext.asyncio import AsyncSession

from app.content.models import PostWorkingCopy
from app.core.readers.models import DeletedAccount
from app.core.writers import AuthorAccount, WritingStop
from tests.image_samples import png
from tests.integration.admin_client import (
    AUTHOR,
    STRANGER,
    WRITER,
    WRITER_B,
    add_writer,
    admin_client,
    build_app,
    publish_as_owner_approved,
    same_app_client,
    token,
)
from tests.integration.author_content import PEN_NAME, seed_others, seed_writer, stored_rows
from tests.integration.posts_factory import make_post
from tests.integration.test_admin_access import (
    _SITE_OPERATIONS,
    _admin_operations,
    _answers,
    _assert_refused,
    _review_operations,
)

_ADMIN = "/api/v1/admin"
_POSTS = f"{_ADMIN}/posts"
_MY_DATA = f"{_ADMIN}/my-data"
_LEAVE = {"keepPublished": False, "confirm": True}
_NO_STORE = "private, no-store"
_SECRET = "站长的秘密草稿"
_STOPPED_AT = datetime(2027, 1, 5, 6, 3, 22, tzinfo=UTC)

_ALLOWED = "allowed"
_Cell = str | tuple[int, str | None]
_LOGIN: _Cell = (401, "unauthenticated")
_MFA: _Cell = (403, "mfa_required")
_NOT_AUTHOR: _Cell = (403, "not_author")
_NOT_STARTED: _Cell = (403, "not_started")
_PAUSED: _Cell = (403, "writing_paused")
_STOPPED: _Cell = (403, "writing_stopped")
_HIDDEN: _Cell = (404, None)


@dataclass(frozen=True)
class _Who:
    """A row of the table. What `on` and `off` answer is for the writing routes, for the
    review routes, and for exporting and leaving."""

    name: str
    on: tuple[_Cell, _Cell, _Cell]
    off: tuple[_Cell, _Cell, _Cell]
    sub: str | None = WRITER
    mfa: bool = True
    listed: bool = False
    stopped: bool = False
    deleted: bool = False
    author: str | None = AUTHOR


def _each_mfa(name: str, **values: Any) -> list[_Who]:
    """Nobody but the site owner is asked for the second factor, so it must make no difference."""
    return [
        _Who(f"{name}-{'有' if mfa else '没有'}两步验证", mfa=mfa, **values)
        for mfa in (True, False)
    ]


def _same(*cells: _Cell) -> dict[str, Any]:
    return {"on": cells, "off": cells}


_WITHOUT_OWNER: dict[str, dict[str, Any]] = {
    "没开始过": {},
    "已开始写作": {"listed": True},
    "被停写": {"listed": True, "stopped": True},
    "已注销": {"deleted": True},
    "原来的站长": {"sub": AUTHOR},
}

_TABLE = [
    _Who("未登录", sub=None, **_same(_LOGIN, _LOGIN, _LOGIN)),
    _Who("站长没过两步验证", sub=AUTHOR, mfa=False, **_same(_MFA, _MFA, _MFA)),
    # nothing of these may turn the owner into just another writer
    _Who(
        "站长没过两步验证且名单里碰巧有他",
        sub=AUTHOR,
        mfa=False,
        listed=True,
        **_same(_MFA, _MFA, _MFA),
    ),
    _Who(
        "站长没过两步验证且有停写与注销记录",
        sub=AUTHOR,
        mfa=False,
        stopped=True,
        deleted=True,
        **_same(_MFA, _MFA, _MFA),
    ),
    _Who("站长", sub=AUTHOR, **_same(_ALLOWED, _ALLOWED, _ALLOWED)),
    _Who(
        "站长且名单与停写里碰巧有他",
        sub=AUTHOR,
        listed=True,
        stopped=True,
        **_same(_ALLOWED, _ALLOWED, _ALLOWED),
    ),
    *_each_mfa(
        "已开始写作",
        listed=True,
        on=(_ALLOWED, _HIDDEN, _ALLOWED),
        off=(_PAUSED, _HIDDEN, _ALLOWED),
    ),
    *_each_mfa("被停写", listed=True, stopped=True, **_same(_STOPPED, _HIDDEN, _ALLOWED)),
    *_each_mfa("被停写且已退出", stopped=True, **_same(_STOPPED, _HIDDEN, _STOPPED)),
    _Who(
        "没开始过-有两步验证",
        on=(_NOT_STARTED, _HIDDEN, _NOT_STARTED),
        off=(_NOT_AUTHOR, _HIDDEN, _NOT_AUTHOR),
    ),
    _Who(
        "没开始过-没有两步验证",
        mfa=False,
        on=(_NOT_STARTED, _HIDDEN, _NOT_STARTED),
        off=(_MFA, _HIDDEN, _MFA),
    ),
    *_each_mfa("已注销", deleted=True, **_same(_LOGIN, _HIDDEN, _LOGIN)),
    *_each_mfa(
        "已注销而名单与停写里还有",
        listed=True,
        stopped=True,
        deleted=True,
        **_same(_LOGIN, _HIDDEN, _LOGIN),
    ),
    # without a configured owner nobody is asked about in the database, and nobody is let in
    *[
        _Who(
            f"没有配置站长-{name}-{'有' if mfa else '没有'}两步验证",
            author=None,
            mfa=mfa,
            **_same(*((_NOT_AUTHOR, _HIDDEN, _NOT_AUTHOR) if mfa else (_MFA, _HIDDEN, _MFA))),
            **values,
        )
        for mfa in (True, False)
        for name, values in _WITHOUT_OWNER.items()
    ],
]


async def _stop(session: AsyncSession, user_id: str) -> None:
    session.add(WritingStop(user_id=user_id, stopped_at=_STOPPED_AT))
    await session.commit()


async def _seed(session: AsyncSession, who: _Who) -> None:
    """The site owner's draft, which nobody else may hear of, and what is known of the caller."""
    session.add(PostWorkingCopy(title=_SECRET))
    await session.commit()
    if who.sub is None:
        return
    if who.listed:
        await add_writer(session, who.sub)
    if who.stopped:
        await _stop(session, who.sub)
    if who.deleted:
        session.add(DeletedAccount(user_id=who.sub))
        await session.commit()


def _as(sub: str, *, mfa: bool = False) -> dict[str, str]:
    return {"Cookie": f"cx_access={token(sub=sub, mfa=mfa)}"}


def _is_my_data(path: str) -> bool:
    return f"{path}/".startswith(f"{_MY_DATA}/")


@pytest.mark.parametrize("opened", [True, False], ids=["开关开", "开关关"])
@pytest.mark.parametrize("who", _TABLE, ids=lambda who: who.name)
async def test_写作接口只对作者开放__权限表逐格(
    postgres_url: str, db_session: AsyncSession, who: _Who, opened: bool
) -> None:
    await _seed(db_session, who)
    before = await stored_rows(db_session)
    app = build_app(postgres_url, author=who.author, open_writing=opened)
    operations = _admin_operations(app)
    reviews = _review_operations(operations)
    mine = {(method, path) for method, path in operations if _is_my_data(path)}
    writing = operations - reviews - mine
    # so that finding nothing cannot pass
    assert mine == {
        ("GET", _MY_DATA),
        ("GET", f"{_MY_DATA}/export"),
        ("HEAD", f"{_MY_DATA}/export"),
        ("POST", f"{_MY_DATA}/leave"),
    }
    assert {("POST", f"{_POSTS}/{{post_id}}/{name}") for name in ("submit", "publish")} <= writing
    # the admin pages and the review of profiles are the owner's only, not writing routes
    assert reviews >= _SITE_OPERATIONS | {
        ("GET", f"{_ADMIN}/profile-reviews"),
        ("POST", f"{_ADMIN}/profile-reviews/approve"),
        ("POST", f"{_ADMIN}/profile-reviews/return"),
    }

    cookie = None if who.sub is None else token(sub=who.sub, mfa=who.mfa)
    async with admin_client(postgres_url, app=app, cookie=cookie) as client:
        answers = await _answers(client, operations)

    for routes, cell in zip((writing, reviews, mine), who.on if opened else who.off, strict=True):
        for operation in routes:
            status, code, cached = answers[operation]
            assert cached == _NO_STORE, operation
            if cell == _ALLOWED:
                # let in, whatever the route then says about a request with nothing in it
                assert status not in (401, 403), (operation, status, code)
            else:
                # an answer to HEAD has no body, so no code to read
                expected = (cell[0], None) if operation[0] == "HEAD" else cell
                assert (status, code) == expected, operation
    # no request had anything to store, and asking leaves nothing behind
    assert await stored_rows(db_session) == before


@pytest.mark.parametrize("opened", [True, False], ids=["开关开", "开关关"])
@pytest.mark.parametrize(
    "who", [who for who in _TABLE if who.sub != AUTHOR or not who.mfa], ids=lambda who: who.name
)
async def test_写作接口只对作者开放__站长的草稿不出现在别人的响应里(
    postgres_url: str, db_session: AsyncSession, who: _Who, opened: bool
) -> None:
    await _seed(db_session, who)
    draft = (await stored_rows(db_session))["post_working_copies"][0]["id"]
    app = build_app(postgres_url, author=who.author, open_writing=opened)
    addresses = [_POSTS, f"{_POSTS}/{draft}", f"{_ADMIN}/reviews", _MY_DATA, f"{_MY_DATA}/export"]

    cookie = None if who.sub is None else token(sub=who.sub, mfa=who.mfa)
    async with admin_client(postgres_url, app=app, cookie=cookie) as client:
        answers = [await client.get(address) for address in addresses]
        missing = await client.get(f"{_POSTS}/{uuid.uuid4()}")
    async with admin_client(postgres_url) as owner:
        real = await owner.get(f"{_POSTS}/{draft}")

    for answer in answers:
        assert _SECRET.encode() not in answer.content
        assert who.sub is None or who.sub.encode() not in answer.content
    assert (answers[1].status_code, answers[1].content) == (missing.status_code, missing.content)
    # there is something to leak
    assert real.json()["title"] == _SECRET


@pytest.mark.parametrize("listed", [False, True], ids=["不在名单", "名单里碰巧有他"])
@pytest.mark.parametrize("opened", [True, False], ids=["开关开", "开关关"])
async def test_写作接口只对作者开放__站长没过两步验证时不降级(
    postgres_url: str, db_session: AsyncSession, opened: bool, listed: bool
) -> None:
    if listed:
        await add_writer(db_session, AUTHOR)
    db_session.add(PostWorkingCopy(title=_SECRET))
    await db_session.commit()
    before = await stored_rows(db_session)
    app = build_app(postgres_url, open_writing=opened)

    async with admin_client(postgres_url, app=app, mfa=False) as owner:
        refused = [
            await owner.get(_POSTS),
            await owner.post(_POSTS, json={"id": str(uuid.uuid4()), "title": "标题"}),
            await owner.put(f"{_ADMIN}/media/{uuid.uuid4()}", content=png(4, 3)),
            await owner.put(f"{_ADMIN}/profile", json={"name": "站长", "bio": ""}),
            await owner.get(f"{_MY_DATA}/export"),
            await owner.post(f"{_MY_DATA}/leave", json=_LEAVE),
        ]

    for response in refused:
        _assert_refused(response, 403, "mfa_required")
        assert _SECRET not in response.text
    after = await stored_rows(db_session)
    assert after == before
    assert (AUTHOR in repr(after)) is listed


async def test_写作接口只对作者开放__开启后的普通作者(
    postgres_url: str, db_session: AsyncSession
) -> None:
    await add_writer(db_session, WRITER)
    await add_writer(db_session, WRITER_B)
    db_session.add_all(
        [PostWorkingCopy(title=_SECRET), PostWorkingCopy(title="别人的", user_id=WRITER_B)]
    )
    await db_session.commit()
    app = build_app(postgres_url, open_writing=True)

    async with admin_client(postgres_url, app=app, sub=WRITER, mfa=False) as writer:
        created = await writer.post(_POSTS, json={"id": str(uuid.uuid4()), "title": "甲的"})
        listed = await writer.get(_POSTS)
        refused = await writer.get(_POSTS, headers=_as(STRANGER))
        refused_write = await writer.post(
            _POSTS, json={"id": str(uuid.uuid4()), "title": "乙的"}, headers=_as(STRANGER)
        )

    assert created.status_code == 201, created.text
    assert listed.status_code == 200, listed.text
    assert [item["title"] for item in listed.json()["items"]] == ["甲的"]
    for response in (refused, refused_write):
        _assert_refused(response, 403, "not_started")
    assert STRANGER not in repr(await stored_rows(db_session))


@pytest.mark.parametrize("opened", [True, False], ids=["开关开", "开关关"])
async def test_写作接口只对作者开放__直接发布与提交审核(
    postgres_url: str, db_session: AsyncSession, opened: bool
) -> None:
    await add_writer(db_session, WRITER)
    drafts = [
        PostWorkingCopy(slug="w", title="题", summary="摘", body_markdown="文", user_id=owner)
        for owner in (WRITER, None)
    ]
    db_session.add_all(drafts)
    await db_session.commit()
    theirs, owners = (f"{_POSTS}/{draft.id}" for draft in drafts)
    app = build_app(postgres_url, open_writing=opened)

    async with (
        admin_client(postgres_url, app=app, sub=WRITER, mfa=False) as writer,
        same_app_client(app, sub=AUTHOR) as owner,
    ):
        published = await writer.post(f"{theirs}/publish", json={"version": 1})
        submitted = await writer.post(f"{theirs}/submit", json={"version": 1})
        by_owner = await owner.post(f"{owners}/submit", json={"version": 1})
        left = await owner.post(f"{_MY_DATA}/leave", json=_LEAVE)

    _assert_refused(published, 403, "review_required" if opened else "writing_paused")
    if opened:
        assert submitted.status_code == 200, submitted.text
    else:
        _assert_refused(submitted, 403, "writing_paused")
    _assert_refused(by_owner, 409, "owner_publishes")
    _assert_refused(left, 409, "owner_cannot_leave")


@pytest.mark.parametrize("opened", [True, False], ids=["开关开", "开关关"])
@pytest.mark.parametrize("listed", [True, False], ids=["没退出", "已退出"])
async def test_停写的人不能重新开始__答复带停写时间与能不能退出(
    postgres_url: str, db_session: AsyncSession, listed: bool, opened: bool
) -> None:
    if listed:
        await add_writer(db_session, WRITER)
    await _stop(db_session, WRITER)
    app = build_app(postgres_url, open_writing=opened)

    async with admin_client(postgres_url, app=app, sub=WRITER, mfa=False) as writer:
        refused = [
            await writer.get(_POSTS),
            await writer.post(_POSTS, json={"id": str(uuid.uuid4()), "title": "标题"}),
        ]
        if not listed:
            refused.append(await writer.get(f"{_MY_DATA}/export"))

    for response in refused:
        _assert_refused(response, 403, "writing_stopped")
        assert response.json()["params"] == {
            "stoppedAt": int(_STOPPED_AT.timestamp()),
            "canLeave": int(listed),
        }
    assert (await stored_rows(db_session))["post_working_copies"] == []


async def test_停写的人不能重新开始__对下一次请求生效(
    postgres_url: str, db_session: AsyncSession
) -> None:
    await add_writer(db_session, WRITER)
    app = build_app(postgres_url, open_writing=True)

    async with admin_client(postgres_url, app=app, sub=WRITER) as writer:
        before = await writer.get(_POSTS)
        await _stop(db_session, WRITER)
        stopped = await writer.get(_POSTS)
        await db_session.execute(delete(WritingStop).where(WritingStop.user_id == WRITER))
        await db_session.commit()
        resumed = await writer.get(_POSTS)

    assert (before.status_code, resumed.status_code) == (200, 200)
    _assert_refused(stopped, 403, "writing_stopped")


async def _opened_then_closed(app: FastAPI, writer: httpx.AsyncClient) -> str:
    """A public post at /posts/hello/ and a draft, written while the switch was on, which is off
    when this returns. The draft's id."""
    content = {"title": "标题", "summary": "摘要", "bodyMarkdown": "正文"}
    ids = {slug: str(uuid.uuid4()) for slug in ("hello", "draft")}
    for slug, post_id in ids.items():
        made = await writer.post(_POSTS, json={"id": post_id, "slug": slug, **content})
        assert made.status_code == 201, made.text
    await publish_as_owner_approved(app, writer, ids["hello"])
    app.state.settings.open_writing_enabled = False
    return ids["draft"]


async def test_开放写作开关__打开过再关掉(postgres_url: str, db_session: AsyncSession) -> None:
    await seed_writer(db_session)
    app = build_app(postgres_url, open_writing=True)

    async with (
        admin_client(postgres_url, app=app, sub=WRITER, mfa=False) as writer,
        same_app_client(app, sub=AUTHOR) as owner,
        same_app_client(app, sub=None) as reader,
    ):
        draft = f"{_POSTS}/{await _opened_then_closed(app, writer)}"
        edit = {"slug": "draft", "title": "改", "summary": "", "bodyMarkdown": "", "version": 1}
        refused = [
            await writer.put(draft, json=edit),
            await writer.put(f"{_ADMIN}/media/{uuid.uuid4()}", content=png(4, 3)),
            await writer.post(f"{draft}/submit", json={"version": 1}),
        ]
        public = await reader.get("/api/v1/posts/hello")
        owners = await owner.post(_POSTS, json={"id": str(uuid.uuid4()), "title": "站长的"})

    for response in refused:
        _assert_refused(response, 403, "writing_paused")
    assert public.status_code == 200, public.text
    assert public.json()["author"]["name"] == PEN_NAME
    assert owners.status_code == 201, owners.text


@pytest.mark.parametrize("why", ["开关关", "被停写"])
async def test_导出与退出始终可用__关闭时退出(
    postgres_url: str, db_session: AsyncSession, why: str
) -> None:
    await seed_others(db_session)
    await seed_writer(db_session)
    app = build_app(postgres_url, open_writing=True)

    async with admin_client(postgres_url, app=app, sub=WRITER, mfa=False) as writer:
        await _opened_then_closed(app, writer)
        if why == "被停写":
            app.state.settings.open_writing_enabled = True
            await _stop(db_session, WRITER)
        status = await writer.get(_MY_DATA)
        exported = await writer.get(f"{_MY_DATA}/export")
        left = await writer.post(f"{_MY_DATA}/leave", json=_LEAVE)
        again = await writer.get(_MY_DATA)

    assert (status.status_code, status.json()["isOwner"]) == (200, False), status.text
    assert exported.status_code == 200, exported.text
    assert exported.headers["content-type"] == "application/zip"
    assert left.status_code == 204, left.text
    _assert_refused(again, 403, "mfa_required" if why == "开关关" else "writing_stopped")
    rows = await stored_rows(db_session)
    assert [row["user_id"] for row in rows["authors"]] == [WRITER_B]
    # the stop is the site owner's, and outlives the leaving
    stops = [] if why == "开关关" else [{"user_id": WRITER, "stopped_at": _STOPPED_AT}]
    assert rows.pop("writing_stops") == stops
    assert WRITER not in repr(rows)


@pytest.mark.parametrize("opened", [True, False], ids=["开关开", "开关关"])
async def test_导出与退出始终可用__站长没过两步验证(
    postgres_url: str, db_session: AsyncSession, opened: bool
) -> None:
    await make_post(db_session, "own", published_at=_STOPPED_AT)
    app = build_app(postgres_url, open_writing=opened)

    async with admin_client(postgres_url, app=app) as owner:
        read = [await owner.get(path) for path in (_MY_DATA, f"{_MY_DATA}/export")]
        without = [
            await owner.get(path, headers=_as(AUTHOR)) for path in (_MY_DATA, f"{_MY_DATA}/export")
        ]

    assert [response.status_code for response in read] == [200, 200], read[0].text
    assert read[0].json()["isOwner"] is True
    for response in without:
        _assert_refused(response, 403, "mfa_required")


async def test_导出与退出始终可用__退出后重新放行要重新开始(
    postgres_url: str, db_session: AsyncSession
) -> None:
    await add_writer(db_session, WRITER)
    app = build_app(postgres_url, open_writing=True)

    async with admin_client(postgres_url, app=app, sub=WRITER) as writer:
        before = await writer.get(_MY_DATA)
        await db_session.execute(delete(AuthorAccount).where(AuthorAccount.user_id == WRITER))
        await db_session.commit()
        after = await writer.get(_MY_DATA)

    assert before.status_code == 200, before.text
    _assert_refused(after, 403, "not_started")

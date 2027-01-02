"""The site owner lists the pen names and bios that wait, approves them and sends them back."""

from __future__ import annotations

import asyncio
import itertools
import uuid
from datetime import timedelta
from typing import Any

import httpx
import pytest
from sqlalchemy import delete, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.content.authors.models import AuthorProfile
from app.content.review import service
from app.core.quota import lock_quota
from app.core.writers import AuthorAccount, lock_member, lock_stops, stop_writing
from tests.integration.admin_client import (
    AUTHOR,
    SITE,
    STRANGER,
    WRITER,
    WRITER_B,
    same_app_client,
    seen_of,
)
from tests.integration.author_content import stored_rows
from tests.integration.overlap import overlapped
from tests.integration.test_profile_proposals import (
    _NEW_BIO,
    _NEW_NAME,
    _NOW,
    _OLD_BIO,
    _OLD_NAME,
    _PROFILE,
    _publish,
    _Site,
    _site,
    _stored,
    site,
)
from tests.integration.test_review_privacy import public_answers

__all__ = ["site"]  # a fixture

_LIST = "/api/v1/admin/profile-reviews"
_REASON = "不能冒充别人"
_GONE = (409, "review_gone")
_TAKEN = [("name", "name_taken", "这个笔名已经有人用了")]
_UNCHANGED = (_OLD_NAME, _OLD_BIO, None, None, None, None)


async def _profile_id(session: AsyncSession, handle: str = "jia") -> uuid.UUID:
    statement = select(AuthorProfile.id).where(AuthorProfile.handle == handle)
    found = (await session.execute(statement)).scalar_one()
    await session.rollback()
    return found


async def _waiting(site: _Site) -> list[dict[str, Any]]:
    response = await site.owner.get(_LIST)
    assert response.status_code == 200, response.text
    items: list[dict[str, Any]] = response.json()["items"]
    return items


async def _one_waiting(site: _Site, name: str = _NEW_NAME, bio: str = _OLD_BIO) -> dict[str, Any]:
    saved = await site.save(name, bio)
    assert saved.status_code == 200, saved.text
    (item,) = await _waiting(site)
    return item


async def _approve(site: _Site, item: dict[str, Any], seen: str | None = None) -> httpx.Response:
    body = {"profileId": item["profileId"], "seen": seen or item["seen"]}
    return await site.owner.post(f"{_LIST}/approve", json=body)


async def _return(
    site: _Site, item: dict[str, Any], reason: str = _REASON, seen: str | None = None
) -> httpx.Response:
    body = {"profileId": item["profileId"], "seen": seen or item["seen"], "reason": reason}
    return await site.owner.post(f"{_LIST}/return", json=body)


def _code(response: httpx.Response) -> tuple[int, str]:
    return response.status_code, response.json()["code"]


# -- the number on the admin pages --


async def test_后台的栏目__概况的资料数和列表的总数一致(
    site: _Site, db_session: AsyncSession
) -> None:
    async def counted() -> tuple[int, int]:
        overview = await site.owner.get("/api/v1/admin/site")
        listed = await site.owner.get(_LIST)
        return overview.json()["pendingProfiles"], listed.json()["total"]

    assert await counted() == (0, 0)
    assert (await site.save(_NEW_NAME)).status_code == 200
    # a writer who never published has nothing that waits on its own
    never = await site.other.put(_PROFILE, json={"name": "乙二", "bio": ""})
    assert never.status_code == 200, never.text
    assert await counted() == (1, 1)
    # taken off the list by hand: nobody could decide on it
    await db_session.execute(delete(AuthorAccount).where(AuthorAccount.user_id == WRITER))
    await db_session.commit()
    assert await counted() == (0, 0)


# -- the list --


async def test_单独审笔名和简介__列表给出新旧对照(site: _Site) -> None:
    item = await _one_waiting(site, _NEW_NAME, _NEW_BIO)
    response = await site.owner.get(_LIST)

    assert response.headers["cache-control"] == "private, no-store"
    body = response.json()
    assert (body["page"], body["pageSize"], body["total"]) == (1, 10, 1)
    assert item.pop("profileId")
    assert item == {
        "handle": "jia",
        "current": {"name": _OLD_NAME, "bio": _OLD_BIO},
        "proposed": {"name": _NEW_NAME, "bio": _NEW_BIO},
        "seen": seen_of("jia", _NEW_NAME, _NEW_BIO),
        "proposedAt": "2030-01-01T02:00:00Z",
        "mixedScripts": False,
        "uncommonLetters": False,
    }


async def test_单独审笔名和简介__最早的在前并分页(site: _Site, db_session: AsyncSession) -> None:
    await _publish(db_session, WRITER_B, "yi-post")
    later = await site.other.put(_PROFILE, json={"name": "乙二", "bio": ""})
    site.clock.now = _NOW - timedelta(hours=1)
    earlier = await site.save(_NEW_NAME)
    assert (later.status_code, earlier.status_code) == (200, 200)

    pages = [
        (await site.owner.get(_LIST, params={"page": page, "page_size": 1})).json()
        for page in (1, 2, 3, 10**30)
    ]
    wrong = [
        await site.owner.get(_LIST, params=params)
        for params in ({"page": 0}, {"page_size": 0}, {"page_size": 51})
    ]

    assert [[i["handle"] for i in p["items"]] for p in pages] == [["jia"], ["yi"], [], []]
    assert [p["total"] for p in pages] == [2] * 4
    assert [r.status_code for r in wrong] == [400] * 3


async def test_单独审笔名和简介__没公开过的作者与退回的都不列出(
    site: _Site, db_session: AsyncSession
) -> None:
    never = await site.other.put(_PROFILE, json={"name": "乙二", "bio": ""})
    assert never.status_code == 200, never.text
    assert await _waiting(site) == []

    item = await _one_waiting(site)
    assert (await _return(site, item)).status_code == 204

    body = (await site.owner.get(_LIST)).json()
    assert (body["items"], body["total"]) == ([], 0)


async def test_单独审笔名和简介__没有等待的_与不在名单里(
    site: _Site, db_session: AsyncSession
) -> None:
    item = await _one_waiting(site)
    await db_session.execute(delete(AuthorAccount).where(AuthorAccount.user_id == WRITER))
    await db_session.commit()
    before = await stored_rows(db_session)

    body = (await site.owner.get(_LIST)).json()
    answers = [await _approve(site, item), await _return(site, item)]

    assert (body["items"], body["total"]) == ([], 0)
    assert [_code(a) for a in answers] == [_GONE] * 2
    assert await stored_rows(db_session) == before


@pytest.mark.parametrize("handle", ["jia", "curry", None], ids=["没有等待的", "站长", "不存在"])
async def test_单独审笔名和简介__没有这份修改(
    site: _Site, db_session: AsyncSession, handle: str | None
) -> None:
    profile_id = await _profile_id(db_session, handle) if handle else uuid.uuid4()
    item = {"profileId": str(profile_id), "seen": seen_of("jia", _OLD_NAME, _OLD_BIO)}
    before = await stored_rows(db_session)

    answers = [await _approve(site, item), await _return(site, item)]

    assert [_code(a) for a in answers] == [_GONE] * 2
    assert await stored_rows(db_session) == before


# -- approving --


async def test_单独审笔名和简介__通过(postgres_url: str, db_session: AsyncSession) -> None:
    async with _site(
        postgres_url, db_session, reactions_enabled=True, view_count_enabled=True
    ) as site:
        # a clock that moves on whenever it is read, so that no rate limit is met
        ticks = itertools.count()
        site.app.state.clock = lambda: _NOW + timedelta(seconds=10 * next(ticks))
        await _publish(db_session, WRITER, "mine")
        item = await _one_waiting(site, _NEW_NAME, _NEW_BIO)

        approved = await _approve(site, item)

        assert (approved.status_code, approved.content) == (204, b""), approved.text
        assert await _waiting(site) == []
        async with same_app_client(site.app, sub=None) as reader:
            answers = await public_answers(
                reader,
                slugs=["mine"],
                tags=[],
                month="2026-05",
                handle="jia",
                queries=[],
                image_names=[],
            )
    texts = [answer.decode() for _, answer in answers.values()]
    assert not [text for text in texts if _OLD_NAME in text or _OLD_BIO in text]
    assert [text for text in texts if _NEW_NAME in text]
    assert [text for text in texts if _NEW_BIO in text]
    assert await _stored(db_session) == (_NEW_NAME, _NEW_BIO, None, None, None, None)


async def test_单独审笔名和简介__只改简介时通过不比笔名(
    site: _Site, db_session: AsyncSession
) -> None:
    """A name that has since come to pass for the owner's must not keep the bio from publishing."""
    item = await _one_waiting(site, _OLD_NAME, _NEW_BIO)
    renamed = await site.owner.put(_PROFILE, json={"name": _OLD_NAME + ".", "bio": ""})
    assert renamed.status_code == 200, renamed.text

    approved = await _approve(site, item)

    assert approved.status_code == 204, approved.text
    assert await _stored(db_session) == (_OLD_NAME, _NEW_BIO, None, None, None, None)


@pytest.mark.parametrize("decision", [_approve, _return], ids=["通过", "退回"])
async def test_单独审笔名和简介__看的时候又改了(
    site: _Site, db_session: AsyncSession, decision: Any
) -> None:
    read = await _one_waiting(site)
    await site.save("Thirdpen")
    before = await stored_rows(db_session)

    refused = await decision(site, read)

    assert _code(refused) == _GONE
    assert await stored_rows(db_session) == before
    assert (await _stored(db_session))[:3] == (_OLD_NAME, _OLD_BIO, "Thirdpen")


@pytest.mark.parametrize("taken", [_NEW_NAME, "Fresh-pen"], ids=["同一个名字", "形近"])
async def test_单独审笔名和简介__笔名已被占用(
    site: _Site, db_session: AsyncSession, taken: str
) -> None:
    item = await _one_waiting(site)
    renamed = await site.owner.put(_PROFILE, json={"name": taken, "bio": ""})
    assert renamed.status_code == 200, renamed.text
    before = await stored_rows(db_session)

    refused = await _approve(site, item)

    assert refused.status_code == 400, refused.text
    assert [(e["field"], e["code"], e["message"]) for e in refused.json()["errors"]] == _TAKEN
    assert await stored_rows(db_session) == before
    assert await _waiting(site) == [item]


# -- sending back --


async def test_退回笔名和简介__退回后作者看到原因(site: _Site, db_session: AsyncSession) -> None:
    item = await _one_waiting(site)

    returned = await _return(site, item, f"  {_REASON} \n")
    read = await site.writer.get(_PROFILE)

    assert (returned.status_code, returned.content) == (204, b""), returned.text
    assert read.json()["proposal"] == {
        "name": _NEW_NAME,
        "bio": _OLD_BIO,
        "state": "returned",
        "reason": _REASON,
    }
    stored = (_OLD_NAME, _OLD_BIO, _NEW_NAME, _OLD_BIO, None, _REASON)
    assert await _stored(db_session) == stored
    # gone from what waits: neither decision finds it again
    assert [_code(await d(site, item)) for d in (_approve, _return)] == [_GONE] * 2


@pytest.mark.parametrize(
    ("reason", "code"),
    [(" \n ", "required"), ("长" * 501, "too_long"), ("原\x00因", "invalid_format")],
    ids=["空原因", "太长", "不允许的字符"],
)
async def test_退回笔名和简介__空原因(
    site: _Site, db_session: AsyncSession, reason: str, code: str
) -> None:
    item = await _one_waiting(site)
    before = await stored_rows(db_session)

    refused = await _return(site, item, reason)

    assert refused.status_code == 400, refused.text
    assert [(e["field"], e["code"]) for e in refused.json()["errors"]] == [("reason", code)]
    assert await stored_rows(db_session) == before


_ID = "00000000-0000-4000-8000-000000000000"


@pytest.mark.parametrize(
    ("action", "body"),
    [
        ("approve", {"profileId": _ID}),
        ("approve", {"seen": "x"}),
        ("approve", {"profileId": "not-an-id", "seen": "x"}),
        ("approve", {"profileId": _ID, "seen": "x", "reason": "r"}),
        ("return", {"profileId": _ID, "seen": "x"}),
        ("return", {"profileId": _ID, "reason": "r"}),
        ("return", {"seen": "x", "reason": "r"}),
    ],
)
async def test_单独审笔名和简介__请求缺了或多了字段(
    site: _Site, db_session: AsyncSession, action: str, body: dict[str, str]
) -> None:
    await _one_waiting(site)
    before = await stored_rows(db_session)

    refused = await site.owner.post(f"{_LIST}/{action}", json=body)

    assert refused.status_code == 400, refused.text
    assert await stored_rows(db_session) == before


def test_审核时不露账号__网址里没有资料编号(site: _Site) -> None:
    """The load balancer logs addresses, which would then tell whom the owner decided about."""
    paths = {path for path in site.app.openapi()["paths"] if path.startswith(_LIST)}

    assert paths == {_LIST, f"{_LIST}/approve", f"{_LIST}/return"}


# -- who may ask --


async def test_审核时不露账号__站长读取(site: _Site, db_session: AsyncSession) -> None:
    await _publish(db_session, WRITER_B, "yi-post")
    item = await _one_waiting(site)
    stale = {**item, "seen": "0" * 64}

    answers = [
        await site.owner.get(_LIST),
        await _approve(site, stale),
        await _return(site, stale),
        await _approve(site, item),
    ]

    assert [a.status_code for a in answers] == [200, 409, 409, 204]
    for answer in answers:
        told = answer.text + str(answer.headers)
        assert not [secret for secret in (AUTHOR, WRITER, WRITER_B) if secret in told]


async def test_审核时不露账号__别人读取与用错请求方法(
    site: _Site, db_session: AsyncSession
) -> None:
    item = await _one_waiting(site)
    body = {"profileId": item["profileId"], "seen": item["seen"], "reason": _REASON}
    approve, give_back = f"{_LIST}/approve", f"{_LIST}/return"
    routes = [("GET", _LIST), ("POST", approve), ("POST", give_back)]
    wrong = [("POST", _LIST), ("DELETE", _LIST), ("GET", approve), ("PUT", give_back)]
    before = await stored_rows(db_session)
    missing = "/api/v1/admin/no-such"

    for sub, asked in ((WRITER, routes), (STRANGER, routes), (AUTHOR, wrong)):
        async with same_app_client(site.app, sub=sub) as client:
            for method, path in asked:
                answer = await client.request(method, path, json=body)
                nothing = await client.request(method, missing, json=body)
                assert answer.status_code == 404, (sub, method, path)
                assert answer.content == nothing.content
                assert answer.headers.multi_items() == nothing.headers.multi_items()
    async with same_app_client(site.app, sub=None) as reader:
        answers = [
            await reader.request(method, path, json=body, headers={"Origin": SITE})
            for method, path in routes
        ]

    assert [_code(a) for a in answers] == [(401, "unauthenticated")] * 3
    assert await stored_rows(db_session) == before


@pytest.mark.parametrize("decision", ["approve", "return"])
@pytest.mark.parametrize(
    "origin", ["https://evil.example", "null", None], ids=["别的网站", "null", "没有"]
)
async def test_审核时不露账号__来源不对时不能决定(
    site: _Site, db_session: AsyncSession, decision: str, origin: str | None
) -> None:
    item = await _one_waiting(site)
    stored = await _stored(db_session)
    body = {"profileId": item["profileId"], "seen": item["seen"]}  # one that would be carried out
    if decision == "return":
        body["reason"] = _REASON
    request = site.owner.build_request("POST", f"{_LIST}/{decision}", json=body)
    del request.headers["origin"]
    if origin is not None:
        request.headers["origin"] = origin

    response = await site.owner.send(request)

    assert _code(response) == (403, "origin_not_allowed")
    assert await _stored(db_session) == stored


# -- mixed letters --


@pytest.mark.parametrize(
    ("name", "mixed"), [("Мaria", True), ("Curry的猫", False)], ids=["拉丁加西里尔", "中文加英文"]
)
async def test_提示混用字母的笔名(site: _Site, name: str, mixed: bool) -> None:
    item = await _one_waiting(site, name)

    assert (item["proposed"]["name"], item["mixedScripts"]) == (name, mixed)


async def test_提示少见文字的笔名(site: _Site) -> None:
    lisu = "\ua4ee\ua4d3\ua4df\ua4f2\ua4e0"
    item = await _one_waiting(site, lisu)

    assert (item["proposed"]["name"], item["mixedScripts"], item["uncommonLetters"]) == (
        lisu,
        False,
        True,
    )


# -- at the same moment --


@pytest.mark.parametrize("approval_first", [True, False], ids=["通过先到", "退回先到"])
async def test_单独审笔名和简介__两个窗口一个通过一个退回恰有一个成功(
    site: _Site, db_session: AsyncSession, approval_first: bool
) -> None:
    item = await _one_waiting(site, _NEW_NAME, _NEW_BIO)
    decisions = [_approve(site, item), _return(site, item)]
    if not approval_first:
        decisions.reverse()

    first, second = await overlapped(db_session, *decisions, table="author_profiles")

    assert (first.status_code, _code(second)) == (204, _GONE), first.text
    stored = await _stored(db_session)
    if approval_first:
        assert stored == (_NEW_NAME, _NEW_BIO, None, None, None, None)
    else:
        assert stored == (_OLD_NAME, _OLD_BIO, _NEW_NAME, _NEW_BIO, None, _REASON)


@pytest.mark.parametrize("save_first", [True, False], ids=["改资料先到", "通过先到"])
async def test_单独审笔名和简介__改资料与通过同时到达(
    site: _Site, db_session: AsyncSession, save_first: bool
) -> None:
    """Only the bio changes, so that `pen-names` does not put the two in turn by itself."""
    item = await _one_waiting(site, _OLD_NAME, _NEW_BIO)
    requests = [site.save(_OLD_NAME, "thirdbio"), _approve(site, item)]
    if not save_first:
        requests.reverse()

    answers = await overlapped(db_session, *requests, table="author_profiles")

    stored = await _stored(db_session)
    if save_first:
        saved, decided = answers
        assert (saved.status_code, _code(decided)) == (200, _GONE), saved.text
        assert stored[:4] == (_OLD_NAME, _OLD_BIO, _OLD_NAME, "thirdbio")
    else:
        decided, saved = answers
        assert (decided.status_code, saved.status_code) == (204, 200), decided.text
        assert stored[:4] == (_OLD_NAME, _NEW_BIO, _OLD_NAME, "thirdbio")


# -- waiting for somebody else --


@pytest.mark.parametrize("decision", [_approve, _return], ids=["通过", "退回"])
@pytest.mark.parametrize("held", ["资料行", "正在退出"])
async def test_单独审笔名和简介__等锁等不到就什么都不改(
    site: _Site,
    db_session: AsyncSession,
    monkeypatch: pytest.MonkeyPatch,
    held: str,
    decision: Any,
) -> None:
    monkeypatch.setattr(service, "LOCK_SECONDS", 0.3)
    item = await _one_waiting(site)
    before = await stored_rows(db_session)
    if held == "资料行":
        statement = update(AuthorProfile).where(AuthorProfile.handle == "jia")
        await db_session.execute(statement.values(bio=AuthorProfile.bio))
        code, message = "profile_busy", "有别的操作正在处理这份资料，请稍后再试"
    else:
        await lock_member(db_session, WRITER, exclusive=True)
        code, message = "writer_leaving", "这位作者正在退出或注销，请稍后再试"

    try:
        async with asyncio.timeout(3):
            refused = await decision(site, item)
    finally:
        await db_session.rollback()

    assert _code(refused) == (429, code), refused.text
    assert refused.json()["message"] == message
    assert (refused.json()["retryAfterSeconds"], refused.headers["retry-after"]) == (5, "5")
    assert await stored_rows(db_session) == before
    assert (await decision(site, item)).status_code == 204


async def test_单独审笔名和简介__通过时等查重锁也只等那么久(
    site: _Site, db_session: AsyncSession, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(service, "LOCK_SECONDS", 0.3)
    item = await _one_waiting(site)
    before = await stored_rows(db_session)
    await lock_quota(db_session, "pen-names")

    try:
        async with asyncio.timeout(3):
            refused = await _approve(site, item)
    finally:
        await db_session.rollback()

    assert _code(refused) == (429, "profile_busy"), refused.text
    assert await stored_rows(db_session) == before


# -- a stop of the writer (add-writer-controls D10) --


@pytest.mark.parametrize("decide", [_approve, _return], ids=["approve", "return"])
async def test_单独审笔名和简介__停写不挡站长处理(
    site: _Site, db_session: AsyncSession, decide: Any
) -> None:
    item = await _one_waiting(site)
    assert await stop_writing(db_session, WRITER, _NOW)
    await db_session.commit()

    assert (await decide(site, item)).is_success


@pytest.mark.parametrize("decide", [_approve, _return], ids=["approve", "return"])
async def test_单独审笔名和简介__正在停写时不久等(
    site: _Site, db_session: AsyncSession, monkeypatch: pytest.MonkeyPatch, decide: Any
) -> None:
    monkeypatch.setattr(service, "LOCK_SECONDS", 0.3)
    item = await _one_waiting(site)
    # what a stop holds while it is under way
    await lock_stops(db_session, WRITER, exclusive=True)

    async with asyncio.timeout(3):
        refused = await decide(site, item)

    assert _code(refused) == (429, "profile_busy")
    await db_session.rollback()
    assert (await decide(site, item)).is_success

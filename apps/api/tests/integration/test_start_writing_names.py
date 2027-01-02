"""The pen name somebody starts with is compared with the others as a later change is
(add-open-writing D9, add-profile-review D10-D13). The races are forced, against real PostgreSQL."""

from __future__ import annotations

from collections.abc import AsyncIterator
from typing import Any

import httpx
import pytest
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.writers import GUIDELINES_VERSION
from tests.integration.admin_client import STRANGER, same_app_client
from tests.integration.author_content import stored_rows
from tests.integration.overlap import overlapped
from tests.integration.test_author_leave import _notify_deleted
from tests.integration.test_profile_proposals import (
    _errors,
    _send_back,
    _Site,
    site,
)

__all__ = ["site"]  # a fixture

_START = "/api/v1/me/writing"
_TAKEN = ("name", "name_taken", "这个笔名已经有人用了")
_ANOTHER = "stranger-two"


@pytest.fixture
async def newcomer(site: _Site) -> AsyncIterator[httpx.AsyncClient]:
    async with same_app_client(site.app, sub=STRANGER) as client:
        yield client


async def _start(
    client: httpx.AsyncClient, name: str, handle: str = "linyi", **changes: Any
) -> httpx.Response:
    form = {"name": name, "handle": handle, "bio": "", "agreed": True}
    return await client.post(
        _START, json=form | {"guidelinesVersion": GUIDELINES_VERSION} | changes
    )


def _outcome(response: httpx.Response) -> str:
    if response.is_success:
        return "ok"
    return ",".join(code for _, code, _ in _errors(response))


@pytest.mark.parametrize(
    "name", ["Freshpen", "freshpen", "Fresh-pen", "\u041eld\u0435rpen"], ids=ascii
)
async def test_开始写作__别人公开的与等待通过的笔名和形近写法都不能用(
    site: _Site, newcomer: httpx.AsyncClient, db_session: AsyncSession, name: str
) -> None:
    assert (await site.save("Freshpen")).status_code == 200  # waits: Olderpen stays public
    before = await stored_rows(db_session)

    refused = await _start(newcomer, name)

    assert _errors(refused) == [_TAKEN]
    assert await stored_rows(db_session) == before


async def test_开始写作__笔名被占与地址和同意一次说完(
    site: _Site, newcomer: httpx.AsyncClient
) -> None:
    refused = await _start(newcomer, "0lderpen", "jia", agreed=False)

    assert [(field, code) for field, code, _ in _errors(refused)] == [
        ("name", "name_taken"),
        ("handle", "handle_taken"),
        ("agreed", "agreement_required"),
    ]


@pytest.mark.parametrize(
    ("name", "code"),
    [("Ad-min", "name_reserved"), ("a\u2800b", "name_invalid")],
    ids=["保留名的形近写法", "看不见的字"],
)
async def test_开始写作__保留名与看不见的字用改资料的那套规则(
    newcomer: httpx.AsyncClient, name: str, code: str
) -> None:
    assert [found for _, found, _ in _errors(await _start(newcomer, name))] == [code]


async def test_开始写作__被退回的笔名可以用(
    site: _Site, newcomer: httpx.AsyncClient, db_session: AsyncSession
) -> None:
    assert (await site.save("Freshpen")).status_code == 200
    await _send_back(db_session)

    assert (await _start(newcomer, "Freshpen")).status_code == 201


@pytest.mark.parametrize("second", ["Anna", "\u0410nna"], ids=["同一个名字", "形近的名字"])
async def test_开始写作__两个人同时开始只有一个成功(
    site: _Site, newcomer: httpx.AsyncClient, db_session: AsyncSession, second: str
) -> None:
    async with same_app_client(site.app, sub=_ANOTHER) as another:
        answers = await overlapped(
            db_session,
            _start(newcomer, "Anna"),
            _start(another, second, "other"),
            table="author_profiles",
        )

    assert [_outcome(answer) for answer in answers] == ["ok", "name_taken"]


@pytest.mark.parametrize("start_first", [True, False], ids=["开始在前", "改名在前"])
async def test_开始写作__与别人改成形近的名字同时只有一个成功(
    site: _Site, newcomer: httpx.AsyncClient, db_session: AsyncSession, start_first: bool
) -> None:
    start, rename = _start(newcomer, "Anna"), site.save("\u0410nna")

    answers = await overlapped(
        db_session,
        *((start, rename) if start_first else (rename, start)),
        table="author_profiles",
    )

    assert [_outcome(answer) for answer in answers] == ["ok", "name_taken"]


@pytest.mark.parametrize("other", ["退出", "注销", "站长通过资料"])
@pytest.mark.parametrize("start_first", [True, False], ids=["开始在前", "另一件在前"])
async def test_开始写作__与退出_注销_站长通过资料同时没有死锁(
    site: _Site,
    newcomer: httpx.AsyncClient,
    db_session: AsyncSession,
    other: str,
    start_first: bool,
) -> None:
    assert (await site.save("Freshpen")).status_code == 200
    (item,) = (await site.owner.get("/api/v1/admin/profile-reviews")).json()["items"]
    if other == "退出":
        body = {"keepPublished": False, "confirm": True}
        theirs = site.writer.post("/api/v1/admin/my-data/leave", json=body)
    elif other == "注销":
        theirs = _notify_deleted(site.other)
    else:
        approval = {"profileId": item["profileId"], "seen": item["seen"]}
        theirs = site.owner.post("/api/v1/admin/profile-reviews/approve", json=approval)
    start = _start(newcomer, "Anna")

    # `overlapped` fails the test when the two wait for each other
    answers = await overlapped(
        db_session,
        *((start, theirs) if start_first else (theirs, start)),
        table="author_profiles",
    )

    assert all(answer.is_success for answer in answers), [a.text for a in answers]


async def test_开始写作__新开始的人在公开页面里找不到(
    site: _Site, newcomer: httpx.AsyncClient
) -> None:
    started = await _start(newcomer, "Anna")
    again = await _start(newcomer, "Anna")

    assert (started.status_code, again.status_code) == (201, 200)
    for answer in (started, again):
        mine = answer.json()
        assert (mine["proposal"], mine["isPublic"], mine["awaitsFirstPost"]) == (None, False, True)
    async with same_app_client(site.app, sub=None) as reader:
        assert "linyi" not in (await reader.get("/api/v1/authors")).text
        assert (await reader.get("/api/v1/authors/linyi")).status_code == 404
        assert "/authors/linyi/" not in (await reader.get("/api/v1/sitemap.xml")).text


@pytest.mark.parametrize(
    "name",
    [
        "已注销的作者 · Former author",
        "未署名 · Unsigned",
        "已注销的作者 Former author",
        "未署名·unsigned",
        "\u672a\u7f72\u540d \u00b7 Un\u0455igned",
    ],
    ids=ascii,
)
async def test_改笔名__订阅源的两整句与形近写法谁都不能用(
    site: _Site, newcomer: httpx.AsyncClient, name: str
) -> None:
    reserved = [("name", "name_reserved", "这个笔名是保留名，不能使用")]

    assert _errors(await _start(newcomer, name)) == reserved
    assert _errors(await site.save(name)) == reserved
    theirs = {"name": name, "bio": ""}
    assert _errors(await site.owner.put("/api/v1/admin/profile", json=theirs)) == reserved

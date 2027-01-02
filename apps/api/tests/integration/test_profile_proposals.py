"""A writer's new pen name and bio wait for the site owner; readers see the approved ones."""

from __future__ import annotations

import asyncio
import itertools
import json
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from dataclasses import dataclass, field
from datetime import UTC, datetime, timedelta
from typing import Any

import httpx
import pytest
from fastapi import FastAPI
from sqlalchemy import select, text, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.content.authors.models import AuthorProfile
from app.core.quota import lock_quota
from tests.auth_keys import sign
from tests.integration.admin_client import (
    AUTHOR,
    KEY,
    WRITER,
    WRITER_B,
    add_writer,
    admin_client,
    build_app,
    same_app_client,
)
from tests.integration.overlap import overlapped
from tests.integration.posts_factory import make_post, make_profile
from tests.integration.reader_client import OTHER_READER, reader_token
from tests.integration.test_review_privacy import public_answers

_PROFILE = "/api/v1/admin/profile"
_NOW = datetime(2030, 1, 1, 2, 0, tzinfo=UTC)
_AT = datetime(2026, 5, 1, tzinfo=UTC)
_NEW_NAME, _NEW_BIO = "Freshpen", "freshbio words"
_OLD_NAME, _OLD_BIO = "Olderpen", "olderbio words"
_TAKEN = [("name", "name_taken", "这个笔名已经有人用了")]


@dataclass
class _Clock:
    now: datetime = field(default=_NOW)

    def __call__(self) -> datetime:
        return self.now


@dataclass
class _Site:
    app: FastAPI
    writer: httpx.AsyncClient  # 甲, whose profile is Olderpen
    other: httpx.AsyncClient  # 乙
    owner: httpx.AsyncClient
    clock: _Clock

    async def save(self, name: str, bio: str = _OLD_BIO) -> httpx.Response:
        return await self.writer.put(_PROFILE, json={"name": name, "bio": bio})


@asynccontextmanager
async def _site(postgres_url: str, session: AsyncSession, **settings: Any) -> AsyncIterator[_Site]:
    await make_profile(session, "curry", "站长大名", user_id=None)
    await make_profile(session, "jia", _OLD_NAME, user_id=WRITER, bio=_OLD_BIO)
    await make_profile(session, "yi", "乙", user_id=WRITER_B)
    for account in (WRITER, WRITER_B):
        await add_writer(session, account)
    app = build_app(postgres_url, open_writing=True, **settings)
    clock = _Clock()
    app.state.clock = clock
    async with (
        admin_client(postgres_url, app=app, sub=WRITER) as writer,
        same_app_client(app, sub=WRITER_B) as other,
        same_app_client(app, sub=AUTHOR) as owner,
    ):
        yield _Site(app, writer, other, owner, clock)


async def _publish(session: AsyncSession, user_id: str, slug: str) -> None:
    await make_post(session, slug, published_at=_AT, user_id=user_id)


@pytest.fixture
async def site(postgres_url: str, db_session: AsyncSession) -> AsyncIterator[_Site]:
    """甲 has a published post, so a change of theirs waits; 乙 never had one."""
    async with _site(postgres_url, db_session) as made:
        await _publish(db_session, WRITER, "jia-post")
        yield made


_Stored = tuple[str, str, str | None, str | None, datetime | None, str | None]


async def _stored(session: AsyncSession, handle: str = "jia") -> _Stored:
    """name, bio, proposed name and bio, when it was proposed, why it was returned."""
    profile = AuthorProfile
    statement = select(
        profile.name,
        profile.bio,
        profile.proposed_name,
        profile.proposed_bio,
        profile.proposed_at,
        profile.proposal_reason,
    ).where(profile.handle == handle)
    name, bio, new_name, new_bio, at, reason = (await session.execute(statement)).one()
    await session.rollback()
    return name, bio, new_name, new_bio, at, reason


async def _send_back(session: AsyncSession, reason: str = "不能冒充别人") -> None:
    """As the site owner's return will leave it."""
    assert (await _stored(session))[4] is not None, "nothing waits"
    await session.execute(
        update(AuthorProfile)
        .where(AuthorProfile.handle == "jia")
        .values(proposed_at=None, proposal_reason=reason)
    )
    await session.commit()


def _errors(response: httpx.Response) -> list[tuple[str, str, str]]:
    assert response.status_code == 400, response.text
    return [(e["field"], e["code"], e["message"]) for e in response.json()["errors"]]


def _own(
    name: str = _OLD_NAME,
    bio: str = _OLD_BIO,
    proposal: tuple[str, str, str, str | None] | None = None,
    *,
    public: bool = True,
    first: bool = False,
) -> dict[str, Any]:
    return {
        "handle": "jia",
        "name": name,
        "bio": bio,
        "proposal": None
        if proposal is None
        else dict(zip(("name", "bio", "state", "reason"), proposal, strict=True)),
        "isPublic": public,
        "awaitsFirstPost": first,
    }


# -- every public outlet --


async def _console(reader: httpx.AsyncClient) -> str:
    """What the site owner's console is told of the writer."""
    claims = {"aud": "blog-owner", "type": "owner.query", "sub": AUTHOR, "amr": ...}
    headers = {"Authorization": f"Bearer {sign(KEY, 'admin', **claims)}", "Cookie": ""}
    response = await reader.post(
        "/api/v1/internal/owner/user", json={"id": WRITER}, headers=headers
    )
    assert response.status_code == 200, response.text
    return response.text


async def test_作者公开资料__改了还没通过_每个公开出口都是旧的(
    postgres_url: str, db_session: AsyncSession
) -> None:
    async with _site(
        postgres_url, db_session, reactions_enabled=True, view_count_enabled=True
    ) as site:
        # a clock that moves on whenever it is read, so that no rate limit is met
        ticks = itertools.count()
        site.app.state.clock = lambda: _NOW + timedelta(seconds=10 * next(ticks))
        for slug, owner, month in (("older", None, 4), ("mine", WRITER, 5), ("newer", None, 6)):
            await make_post(
                db_session,
                slug,
                published_at=datetime(2026, month, 1, tzinfo=UTC),
                body="阳台番茄的修剪、浇水与施肥",
                title=f"阳台番茄 {slug}",
                tags=["番茄"],
                user_id=owner,
            )
        async with same_app_client(site.app, sub=None) as reader:

            async def look() -> tuple[dict[str, tuple[int, bytes]], str]:
                answers = await public_answers(
                    reader,
                    slugs=["mine"],
                    tags=["番茄"],
                    month="2026-05",
                    handle="jia",
                    queries=["番茄", _NEW_NAME, _OLD_NAME],
                    image_names=[],
                )
                return answers, await _console(reader)

            def showing(
                found: tuple[dict[str, tuple[int, bytes]], str], *words: str
            ) -> dict[str, list[str]]:
                """The answers with any of the words; a search is asked with them, so what it
                echoes back is left out."""
                answers, console = found
                texts = {key: answer.decode() for key, (_, answer) in answers.items()}
                texts["总后台"] = console
                shown = {}
                for key, answered in texts.items():
                    if key.startswith("搜索"):
                        body = json.loads(answered.partition("\r\n\r\n")[2])
                        answered = json.dumps(body["items"], ensure_ascii=False)
                    if seen := [word for word in words if word in answered]:
                        shown[key] = seen
                return shown

            before = await look()
            # so that finding nothing new later cannot pass for finding nothing at all
            outlets = {key.split(" ")[0] for key in showing(before, _OLD_NAME)}
            assert outlets >= {
                "首页",
                "标签页",
                "按月归档",
                "按作者",
                "文章页",
                "搜索",
                "订阅源",
                "作者列表",
                "作者主页与篇数",
                "总后台",
            }

            saved = await site.save(_NEW_NAME, _NEW_BIO)
            assert saved.status_code == 200, saved.text
            waiting = await look()
            assert showing(waiting, _NEW_NAME, _NEW_BIO) == {}
            assert waiting[0] == before[0]
            assert showing(waiting, _OLD_NAME) == showing(before, _OLD_NAME)

            await _send_back(db_session)
            returned = await look()
            assert showing(returned, _NEW_NAME, _NEW_BIO, "不能冒充别人") == {}
            assert returned[0] == before[0]
            assert showing(returned, _OLD_NAME) == showing(before, _OLD_NAME)

            # the same look finds the new ones once they are the public ones
            await db_session.execute(
                update(AuthorProfile)
                .where(AuthorProfile.handle == "jia")
                .values(name=_NEW_NAME, bio=_NEW_BIO)
            )
            await db_session.commit()
            approved = await look()
            assert {key.split(" ")[0] for key in showing(approved, _NEW_NAME)} == outlets
            assert showing(approved, _NEW_BIO)


# -- saving --


async def test_维护自己的资料__改笔名后保存为等待通过(
    site: _Site, db_session: AsyncSession
) -> None:
    before = await site.writer.get(_PROFILE)

    saved = await site.save("  Freshpen ", f" {_NEW_BIO} ")
    read = await site.writer.get(_PROFILE)
    post = await site.writer.get("/api/v1/posts/jia-post")

    expected = _own(proposal=(_NEW_NAME, _NEW_BIO, "pending", None))
    assert before.json() == _own()
    assert (saved.status_code, saved.json()) == (200, expected)
    assert read.json() == expected
    assert post.json()["author"]["name"] == _OLD_NAME
    stored = (_OLD_NAME, _OLD_BIO, _NEW_NAME, _NEW_BIO, _NOW, None)
    assert await _stored(db_session) == stored


async def test_维护自己的资料__没公开过的作者直接改公开的那一份(
    postgres_url: str, db_session: AsyncSession
) -> None:
    async with _site(postgres_url, db_session) as site:
        saved = await site.save(_NEW_NAME, _NEW_BIO)
        read = await site.writer.get(_PROFILE)

    expected = _own(_NEW_NAME, _NEW_BIO, public=False, first=True)
    assert (saved.status_code, saved.json()) == (200, expected)
    assert read.json() == expected
    assert await _stored(db_session) == (_NEW_NAME, _NEW_BIO, None, None, None, None)


async def test_资料页写明公开了没有__公开过但文章全下线了(
    postgres_url: str, db_session: AsyncSession
) -> None:
    async with _site(postgres_url, db_session) as site:
        await make_post(db_session, "off", status="unpublished", published_at=_AT, user_id=WRITER)
        saved = await site.save(_NEW_NAME)

    proposal = (_NEW_NAME, _OLD_BIO, "pending", None)
    assert saved.json() == _own(proposal=proposal, public=False, first=False)


async def test_资料修改的次数__改回原来的_四列清空(site: _Site, db_session: AsyncSession) -> None:
    await site.save(_NEW_NAME, _NEW_BIO)

    reverted = await site.save(_OLD_NAME, _OLD_BIO)

    assert (reverted.status_code, reverted.json()) == (200, _own())
    assert await _stored(db_session) == (_OLD_NAME, _OLD_BIO, None, None, None, None)


async def test_退回笔名和简介__退回后再改(site: _Site, db_session: AsyncSession) -> None:
    await site.save(_NEW_NAME)
    await _send_back(db_session)

    read = await site.writer.get(_PROFILE)
    saved = await site.save("Thirdpen")

    returned = (_NEW_NAME, _OLD_BIO, "returned", "不能冒充别人")
    assert read.json() == _own(proposal=returned)
    assert saved.json() == _own(proposal=("Thirdpen", _OLD_BIO, "pending", None))
    stored = (_OLD_NAME, _OLD_BIO, "Thirdpen", _OLD_BIO, _NOW, None)
    assert await _stored(db_session) == stored


async def test_退回笔名和简介__退回后存回公开的那一份就清掉(
    site: _Site, db_session: AsyncSession
) -> None:
    await site.save(_NEW_NAME)
    await _send_back(db_session)

    saved = await site.save(_OLD_NAME)

    assert saved.json() == _own()
    assert await _stored(db_session) == (_OLD_NAME, _OLD_BIO, None, None, None, None)


# -- other people's names --


async def test_不能冒用的笔名__公开过的作者改成站长的笔名(
    site: _Site, db_session: AsyncSession
) -> None:
    response = await site.save("站长大名")

    assert _errors(response) == _TAKEN
    assert await _stored(db_session) == (_OLD_NAME, _OLD_BIO, None, None, None, None)


@pytest.mark.parametrize("waiting", [False, True], ids=["public", "own waiting name"])
async def test_不能冒用的笔名__只改简介时不误报重名(
    site: _Site, db_session: AsyncSession, waiting: bool
) -> None:
    # two names that pass for each other, as could be saved before they were compared
    name = "N\u043eva" if waiting else _OLD_NAME
    if waiting:
        await site.save(name)
    await make_profile(
        db_session, "curry", "Nova" if waiting else _OLD_NAME.upper() + " ", user_id=None
    )
    await lock_quota(db_session, "pen-names")  # held by someone else

    async with asyncio.timeout(30):
        response = await site.save(name, _NEW_BIO)
    await db_session.rollback()

    assert response.status_code == 200, response.text
    assert response.json()["proposal"]["bio"] == _NEW_BIO


async def test_不能冒用的笔名__退回的笔名再存要重新比(
    site: _Site, db_session: AsyncSession
) -> None:
    await site.save(_NEW_NAME)
    await _send_back(db_session)
    taken = await site.other.put(_PROFILE, json={"name": _NEW_NAME, "bio": ""})
    assert taken.status_code == 200, taken.text

    response = await site.save(_NEW_NAME, _NEW_BIO)

    assert _errors(response) == _TAKEN


async def test_不能冒用的笔名__笔名正被别人等待通过_退回后放开(
    site: _Site, db_session: AsyncSession
) -> None:
    await site.save(_NEW_NAME)

    refused = await site.other.put(_PROFILE, json={"name": _NEW_NAME, "bio": ""})
    await _send_back(db_session)
    free = await site.other.put(_PROFILE, json={"name": _NEW_NAME, "bio": ""})

    assert _errors(refused) == _TAKEN
    assert free.status_code == 200, free.text


@pytest.mark.parametrize("both_wait", [False, True], ids=["public-pending", "pending-pending"])
@pytest.mark.parametrize(
    ("first_name", "second_name"), [("Same", "same"), ("Anna", "\u0410nna")], ids=ascii
)
async def test_不能冒用的笔名__两人同时存同一个笔名恰有一个成功(
    site: _Site,
    db_session: AsyncSession,
    first_name: str,
    second_name: str,
    both_wait: bool,
) -> None:
    if both_wait:
        await _publish(db_session, WRITER_B, "yi-post")

    answers = await overlapped(
        db_session,
        site.other.put(_PROFILE, json={"name": first_name, "bio": ""}),
        site.save(second_name),
        table="author_profiles",
    )

    assert answers[0].status_code == 200, answers[0].text
    assert _errors(answers[1]) == _TAKEN
    assert await _stored(db_session) == (_OLD_NAME, _OLD_BIO, None, None, None, None)
    theirs = await _stored(db_session, "yi")
    assert theirs[2 if both_wait else 0] == first_name


async def test_不能冒用的笔名__同一人同时保存时换回的旧笔名也要比(
    postgres_url: str, db_session: AsyncSession
) -> None:
    async with _site(postgres_url, db_session) as site:
        # 甲's name passes for the site owner's, as could be saved before names were compared;
        # once 甲 has moved off it, it is not theirs to take back
        await make_profile(db_session, "curry", "Nova", user_id=None)
        await make_profile(db_session, "jia", "N\u043eva", user_id=WRITER, bio=_OLD_BIO)

        answers = await overlapped(
            db_session,
            site.save("Bella"),
            # read while the name was still the old one, so not seen as a new name at first
            site.save("N\u043eva", _NEW_BIO),
            table="author_profiles",
        )

    assert answers[0].status_code == 200, answers[0].text
    assert _errors(answers[1]) == _TAKEN
    assert await _stored(db_session) == ("Bella", _OLD_BIO, None, None, None, None)


# -- how often --


def _limited(response: httpx.Response, retry_after: int = 86400) -> None:
    assert response.status_code == 429, response.text
    assert response.json()["code"] == "profile_limit"
    assert response.json()["params"] == {"limit": 10}
    assert response.headers["retry-after"] == str(retry_after)


async def test_资料修改的次数__第11次(site: _Site, db_session: AsyncSession) -> None:
    for number in range(10):
        saved = await site.save(_OLD_NAME, f"bio {number}")
        assert saved.status_code == 200, saved.text
        site.clock.now += timedelta(seconds=1)
    kept = await _stored(db_session)

    eleventh = await site.save(_OLD_NAME, "bio 10")

    _limited(eleventh, 86400 - 10)
    assert await _stored(db_session) == kept
    # what is stored already is not a change, and is answered though nothing is left
    again = await site.save(_OLD_NAME, "bio 9")
    assert again.status_code == 200, again.text
    site.clock.now = _NOW + timedelta(days=1)
    assert (await site.save(_OLD_NAME, "bio 10")).status_code == 200


async def test_资料修改的次数__再存同样内容不计数不重新排队(
    site: _Site, db_session: AsyncSession
) -> None:
    await site.save(_NEW_NAME)
    for _ in range(12):
        site.clock.now += timedelta(seconds=1)
        again = await site.save(f"  {_NEW_NAME} ")
        assert again.json() == _own(proposal=(_NEW_NAME, _OLD_BIO, "pending", None))

    assert (await _stored(db_session))[4] == _NOW
    for number in range(9):
        assert (await site.save(_NEW_NAME, f"bio {number}")).status_code == 200
    _limited(await site.save(_NEW_NAME, "one too many"), 86400 - 12)


async def test_资料修改的次数__没公开过的作者和改回公开的那一份都计数(
    postgres_url: str, db_session: AsyncSession
) -> None:
    async with _site(postgres_url, db_session) as site:
        for number in range(5):
            assert (await site.save(_OLD_NAME, f"bio {number}")).status_code == 200
        await _publish(db_session, WRITER, "jia-post")
        for number in range(5, 7):
            assert (await site.save(_NEW_NAME, f"bio {number}")).status_code == 200
            assert (await site.save(_OLD_NAME, "bio 4")).status_code == 200
        assert (await site.save(_NEW_NAME, "bio")).status_code == 200

        _limited(await site.save(_OLD_NAME, "bio 4"))


async def test_资料修改的次数__没存成的不计次(site: _Site, db_session: AsyncSession) -> None:
    for number in range(9):
        assert (await site.save(_OLD_NAME, f"bio {number}")).status_code == 200
    for _ in range(3):
        assert _errors(await site.save("站长大名")) == _TAKEN
        assert (await site.save("", "x")).status_code == 400
    async with _commits_fail(db_session):
        failed = await site.save(_OLD_NAME, "lost")
        assert failed.status_code == 500, failed.text

    assert (await site.save(_OLD_NAME, "tenth")).status_code == 200
    _limited(await site.save(_OLD_NAME, "eleventh"))


async def test_资料修改的次数__站长没有限制(site: _Site, db_session: AsyncSession) -> None:
    for number in range(12):
        saved = await site.owner.put(_PROFILE, json={"name": "站长大名", "bio": f"bio {number}"})
        assert saved.status_code == 200, saved.text

    expected = {
        "handle": "curry",
        "name": "站长大名",
        "bio": "bio 11",
        "proposal": None,
        "isPublic": True,
        "awaitsFirstPost": False,
    }
    assert saved.json() == expected
    assert await _stored(db_session, "curry") == ("站长大名", "bio 11", None, None, None, None)


async def test_资料修改的次数__退出写作后不再按账号编号记(
    site: _Site, db_session: AsyncSession
) -> None:
    await site.save(_NEW_NAME)
    assert site.app.state.profile_rate in site.app.state.account_counters
    assert WRITER in site.app.state.profile_rate._counters

    left = await site.writer.post(
        "/api/v1/admin/my-data/leave", json={"keepPublished": False, "confirm": True}
    )

    assert left.status_code == 204, left.text
    assert WRITER not in site.app.state.profile_rate._counters


# -- telling the site owner --


def _lines(capsys: pytest.CaptureFixture[str]) -> list[dict[str, Any]]:
    """The lines about a submission written since the last call, as the service prints them."""
    printed = capsys.readouterr().out
    for private in (_NEW_NAME, _NEW_BIO, WRITER, "Thirdpen"):
        assert not [line for line in printed.splitlines() if "review_" in line and private in line]
    return [json.loads(line) for line in printed.splitlines() if "review_submitted" in line]


async def test_单独审笔名和简介__提醒站长(
    capsys: pytest.CaptureFixture[str], postgres_url: str, db_session: AsyncSession
) -> None:
    await _publish(db_session, WRITER, "jia-post")
    # create_app installs the real formatter, on the output that capsys reads
    async with _site(postgres_url, db_session) as site:
        capsys.readouterr()
        await site.save(_NEW_NAME, _NEW_BIO)
        first = _lines(capsys)
        await site.save("Thirdpen", _NEW_BIO)
        await site.save("Thirdpen", _NEW_BIO)
        await site.save(_OLD_NAME)  # back to the public one: nothing waits
        quiet = _lines(capsys)
        await site.save(_NEW_NAME)
        await _send_back(db_session)
        await site.save(_NEW_NAME)  # waiting again after it was sent back
        again = _lines(capsys)

    (line,) = first
    assert set(line) == {"timestamp", "level", "logger", "message"}
    assert (line["level"], line["message"]) == ("INFO", "review_submitted")
    assert quiet == []
    assert [line["message"] for line in again] == ["review_submitted"] * 2


async def test_单独审笔名和简介__没公开过与没存成都不记(
    capsys: pytest.CaptureFixture[str], postgres_url: str, db_session: AsyncSession
) -> None:
    async with _site(postgres_url, db_session) as site:
        capsys.readouterr()
        assert (await site.save(_NEW_NAME, _NEW_BIO)).status_code == 200
        never_public = _lines(capsys)
        await _publish(db_session, WRITER, "jia-post")
        async with _commits_fail(db_session):
            assert (await site.save("Thirdpen")).status_code == 500
        failed = _lines(capsys)

    assert (never_public, failed) == ([], [])


@asynccontextmanager
async def _commits_fail(session: AsyncSession) -> AsyncIterator[None]:
    """Let a profile be written, and refuse it only when its transaction commits."""
    await session.execute(
        text(
            "CREATE FUNCTION refuse_commit() RETURNS trigger LANGUAGE plpgsql"
            " AS $$ BEGIN RAISE EXCEPTION 'refused at commit'; END $$"
        )
    )
    await session.execute(
        text(
            "CREATE CONSTRAINT TRIGGER refuse_commit AFTER UPDATE ON author_profiles"
            " DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION refuse_commit()"
        )
    )
    await session.commit()
    try:
        yield
    finally:
        await session.rollback()
        await session.execute(text("DROP FUNCTION refuse_commit() CASCADE"))
        await session.commit()


async def test_喜欢与关注导出__只写站长通过了的笔名(
    postgres_url: str, db_session: AsyncSession
) -> None:
    """add-author-follows: what a reader sees of whom they follow, while a new name waits."""
    async with _site(postgres_url, db_session, author_follows_enabled=True) as site:
        await _publish(db_session, WRITER, "jia-post")
        reader = {"Cookie": f"cx_access={reader_token(OTHER_READER)}"}
        body = {"handle": "jia", "following": True}
        followed = await site.writer.put("/api/v1/me/follows", json=body, headers=reader)
        assert followed.status_code == 200, followed.text
        assert (await site.save(_NEW_NAME, _NEW_BIO)).status_code == 200

        listed, feed, export = [
            await site.writer.get(path, headers=reader)
            for path in ("/api/v1/me/follows", "/api/v1/me/follows/posts", "/api/v1/me/export")
        ]

    assert [item["name"] for item in listed.json()["items"]] == [_OLD_NAME]
    assert [item["author"]["name"] for item in feed.json()["items"]] == [_OLD_NAME]
    assert [item["name"] for item in export.json()["follows"]] == [_OLD_NAME]
    for response in (listed, feed, export):
        assert _NEW_NAME not in response.text
        assert _NEW_BIO not in response.text

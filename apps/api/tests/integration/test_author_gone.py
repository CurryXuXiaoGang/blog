"""Nothing of a writer who left is kept, whichever way they left, and leaving ends right when it
arrives together with something else.

Real PostgreSQL. Races that other files already hold, in both orders, are not repeated here:

- leaving (either way) with approving or returning a post:
  test_review_author_left.py, `退出与站长处理同时到达`; with handing one in: `退出与提交同时到达`
- the deletion notice with approving or returning a post:
  test_review_decide.py, `注销与站长处理同时到达`
- the notice with a writer's own requests: test_review_account_deleted.py; every write with
  leaving or the notice, and delete-all leaving behind the notice: test_author_leave.py,
  `退出时仍有写请求`
- leaving with a stop, and leaving or the notice with starting to write: test_writing_races.py,
  `开始_退出_注销与停写互斥`
"""

from __future__ import annotations

import uuid
from collections.abc import AsyncIterator
from datetime import UTC, date, datetime, timedelta
from typing import Any

import httpx
import pytest
from fastapi import FastAPI
from sqlalchemy import event, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.content.authors.models import AuthorProfile
from app.content.follows.models import AuthorFollow
from app.content.interactions.models import (
    PostFavorite,
    PostLike,
    PostViewCount,
    SiteViewDay,
)
from app.content.media.models import Media
from app.content.review.models import PostReview
from app.core.db.base import Base
from app.core.readers import add_deleted_account, lock_account
from app.core.readers.models import Reader
from app.core.writers import AuthorAccount, WritingStop, stop_writing
from tests.auth_keys import sign
from tests.integration import test_author_leave as leaving
from tests.integration.admin_client import (
    AUTHOR,
    KEY,
    STRANGER,
    WRITER,
    WRITER_B,
    admin_client,
    build_app,
    same_app_client,
    seen_of,
)
from tests.integration.author_content import (
    AT,
    BIO,
    PEN_NAME,
    Rows,
    add_reviews,
    age_times,
    image_row,
    rows_mentioning,
    seed_others,
    seed_writer,
    stored_rows,
    stored_times,
    tables_with_an_owner,
    working_copy,
)
from tests.integration.overlap import overlapped
from tests.integration.posts_factory import make_post
from tests.integration.test_author_leave import BUCKET, ENDPOINT, _coarse, _names, _sweep
from tests.integration.test_writing_races import _FORM, _NOW, _stop
from tests.integration.test_writing_races import _seed as _seed_public

_ADMIN = "/api/v1/admin"
_LEAVE = f"{_ADMIN}/my-data/leave"
_NOTICES = "/api/v1/internal/account-events"
_FORMER = {"name": "已注销的作者", "handle": None, "departed": True}

_NEW_NAME = "林二笔名"
_NEW_BIO = "还没通过的简介"
_PROFILE_REASON = "资料退回的原因"
_POST_REASON = "文章退回的原因"
_UNSEEN = "甲的未公开正文"  # in every text of the leaver's that readers cannot see
_GUIDELINES = "甲同意的守则版本"

WAYS = ["删除", "保留", "注销"]
# what of a reader's stays when a writer only leaves (design: 各处删除由谁负责)
_READER_DATA = {"readers": 1, "post_likes": 1, "post_favorites": 1, "author_follows": 2}


@pytest.fixture(autouse=True)
def _no_passes_beside(monkeypatch: pytest.MonkeyPatch) -> None:
    """The app's own hourly and daily passes would run statements of their own."""

    async def never(*_: object) -> None:
        return

    monkeypatch.setattr("app.main.run_sweep", never)
    monkeypatch.setattr("app.main.run_cleanup", never)


bucket = leaving.bucket  # moto, for the passes that move image objects away


@pytest.fixture
def app(postgres_url: str, bucket: Any) -> FastAPI:
    return build_app(postgres_url, open_writing=True, media_bucket=BUCKET, s3_endpoint_url=ENDPOINT)


@pytest.fixture
async def writer(app: FastAPI, postgres_url: str) -> AsyncIterator[httpx.AsyncClient]:
    async with admin_client(postgres_url, app=app, sub=WRITER) as client:
        yield client


@pytest.fixture
async def owner(writer: httpx.AsyncClient, app: FastAPI) -> AsyncIterator[httpx.AsyncClient]:
    async with same_app_client(app, sub=AUTHOR) as client:
        yield client


@pytest.fixture
async def login(writer: httpx.AsyncClient, app: FastAPI) -> AsyncIterator[httpx.AsyncClient]:
    """The login service, calling the app that `writer` keeps running."""
    async with same_app_client(app, sub=None) as client:
        yield client


async def _notify(login: httpx.AsyncClient) -> httpx.Response:
    notice = sign(KEY, "admin", aud="blog-events", type="account.deleted", sub=WRITER, jti="e")
    return await login.post(_NOTICES, headers={"Authorization": f"Bearer {notice}"})


async def _go(way: str, writer: httpx.AsyncClient, login: httpx.AsyncClient) -> httpx.Response:
    if way == "注销":
        return await _notify(login)
    return await writer.post(_LEAVE, json={"keepPublished": way == "保留", "confirm": True})


def _reactions(account: str, post_id: uuid.UUID) -> list[Any]:
    return [
        Reader(user_id=account, nickname="昵称"),
        PostLike(post_id=post_id, user_id=account),
        PostFavorite(post_id=post_id, user_id=account),
    ]


async def _seed(session: AsyncSession) -> None:
    """The site owner, another writer, and the writer who will leave, with something of each of
    them in every table that has an owner. A new such table needs one row added here."""
    await seed_others(session)
    theirs = (
        await session.scalars(select(AuthorProfile).where(AuthorProfile.user_id == WRITER_B))
    ).one()
    theirs.proposed_name, theirs.proposed_bio, theirs.proposed_at = "乙的新笔名", "乙的新简介", AT
    # the site owner reads and reacts under an account id of their own
    post = await make_post(session, "reacted", published_at=AT)
    session.add_all(_reactions(AUTHOR, post.id) + _reactions(WRITER_B, post.id))
    session.add(SiteViewDay(day=date(2026, 12, 1), views=3))
    await add_deleted_account(session, STRANGER)
    session.add(WritingStop(user_id=WRITER_B, stopped_at=AT))
    await session.commit()

    await seed_writer(session)
    mine = (
        await session.scalars(select(AuthorProfile).where(AuthorProfile.user_id == WRITER))
    ).one()
    mine.proposed_name, mine.proposed_bio = _NEW_NAME, _NEW_BIO
    mine.proposal_reason = _PROFILE_REASON
    agreed = (
        await session.scalars(select(AuthorAccount).where(AuthorAccount.user_id == WRITER))
    ).one()
    agreed.guidelines_version = _GUIDELINES
    used = image_row(WRITER)
    session.add_all([used, image_row(WRITER), image_row(WRITER, deleted_at=AT)])
    await session.flush()
    for slug, status, body in (
        ("a-live", "published", f"公开的正文 ![图](/media/{used.id.hex}.png)"),
        ("a-off", "unpublished", _UNSEEN),
    ):
        post = await make_post(
            session, slug, status=status, published_at=AT, body=body, user_id=WRITER
        )
        copy = working_copy(WRITER, id=post.id)
        copy.body_markdown = _UNSEEN  # of the published one, an edit not yet published
        session.add_all([copy, PostViewCount(post_id=post.id, views=5)])
    for deleted_at in (None, AT):
        draft = working_copy(WRITER, deleted_at=deleted_at)
        draft.body_markdown = _UNSEEN
        session.add(draft)
    session.add_all(_reactions(WRITER, post.id))
    # a time of its own: no two stops share one
    session.add(WritingStop(user_id=WRITER, stopped_at=AT - timedelta(days=1)))
    # each of the three follows the other two, so each also has followers
    pages = {p.user_id: p.id for p in await session.scalars(select(AuthorProfile))}
    accounts = {AUTHOR: None, WRITER_B: WRITER_B, WRITER: WRITER}  # account: whose page is theirs
    session.add_all(
        AuthorFollow(user_id=account, author_id=pages[author])
        for account, own in accounts.items()
        for author in accounts.values()
        if author != own
    )
    await session.commit()
    await add_reviews(session, WRITER, body=_UNSEEN, reason=_POST_REASON)


# what a scan finds before the writer leaves: finding nothing afterwards then means something
_SEEDED = {
    WRITER: {
        "authors": 1,
        "author_profiles": 1,
        "posts": 2,
        "post_working_copies": 6,
        "media": 3,
        "post_reviews": 2,
        "writing_stops": 1,
        **_READER_DATA,
    },
    PEN_NAME: {"author_profiles": 1},
    _NEW_NAME: {"author_profiles": 1},
    BIO: {"author_profiles": 1},
    _NEW_BIO: {"author_profiles": 1},
    _PROFILE_REASON: {"author_profiles": 1},
    _POST_REASON: {"post_reviews": 1},
    _GUIDELINES: {"authors": 1},
    _UNSEEN: {"posts": 1, "post_working_copies": 6},
}


# Who has a row of their own in which table before the writer leaves, so that "unchanged" and
# "nothing left" are never said of nothing. A new table with an owner goes into these lists.
# The site owner: author data with no owner, reading under their own account id.
_SITE_OWNER_HAS: dict[str, str | None] = {
    "posts": None,
    "post_working_copies": None,
    "post_slugs": None,  # no owner column, here and below: of a post of theirs
    "post_view_counts": None,
    "media": None,
    "author_profiles": None,
    "readers": AUTHOR,
    "post_likes": AUTHOR,
    "post_favorites": AUTHOR,
    "author_follows": AUTHOR,
}
_SITE_OWNER_LACKS = {
    "authors",  # the site owner is never listed as a writer
    "post_reviews",  # their posts are never reviewed
    "writing_stops",  # nobody stops the site owner
}
_OTHER_WRITER_HAS = {*_SITE_OWNER_HAS, *_SITE_OWNER_LACKS}
# nobody's in either list: a row there is a marker of a deleted account, and neither is deleted
_MARKERS = {"deleted_accounts"}


def _owners_in(rows: Rows, table: str) -> set[str | None]:
    """Whose rows the table holds; a row with no owner column is its post's owner's."""
    posts = {row["id"]: row["user_id"] for row in rows["posts"]}
    return {row["user_id"] if "user_id" in row else posts[row["post_id"]] for row in rows[table]}


def _key(table: str, row: dict[str, Any]) -> tuple[Any, ...]:
    return tuple(row[column.name] for column in Base.metadata.tables[table].primary_key.columns)


def _pages_of_leaver(rows: Rows) -> set[uuid.UUID]:
    return {row["id"] for row in rows["author_profiles"] if row["user_id"] == WRITER}


def _leavers_keys(rows: Rows) -> dict[str, set[tuple[Any, ...]]]:
    """The rows that are the leaver's: theirs by owner, or, with no owner, of a post of theirs.
    And the follows of their page: another account's rows, which go with the page."""
    posts = {row["id"] for row in rows["posts"] if row["user_id"] == WRITER}
    pages = _pages_of_leaver(rows)
    keys = {
        table: {
            _key(table, row)
            for row in found
            if (row["user_id"] == WRITER if "user_id" in row else row.get("post_id") in posts)
        }
        for table, found in rows.items()
    }
    keys["author_follows"] |= {
        _key("author_follows", row) for row in rows["author_follows"] if row["author_id"] in pages
    }
    return keys


def _without(rows: Rows, keys: dict[str, set[tuple[Any, ...]]]) -> Rows:
    return {
        table: [row for row in found if _key(table, row) not in keys[table]]
        for table, found in rows.items()
    }


@pytest.mark.parametrize("way", WAYS)
async def test_离开后审核记录一条不剩__逐表扫描(
    writer: httpx.AsyncClient,
    login: httpx.AsyncClient,
    db_session: AsyncSession,
    way: str,
) -> None:
    await _seed(db_session)
    # every table with an owner, but the one that only leaving itself writes
    assert set(_SEEDED[WRITER]) == await tables_with_an_owner(db_session) - {"deleted_accounts"}
    assert {needle: await rows_mentioning(db_session, [needle]) for needle in _SEEDED} == _SEEDED
    before = await stored_rows(db_session)
    leavers = _leavers_keys(before)
    others = _without(before, leavers)
    # both lists name every table with an owner, and the two whose rows belong by post
    listed = await tables_with_an_owner(db_session) - _MARKERS | {"post_slugs", "post_view_counts"}
    assert set(_SITE_OWNER_HAS) | _SITE_OWNER_LACKS == listed
    assert listed == _OTHER_WRITER_HAS
    # in `others`, which is what is compared below
    for table, account in _SITE_OWNER_HAS.items():
        assert account in _owners_in(others, table), f"nothing of the site owner's in {table}"
    for table in _SITE_OWNER_LACKS:
        owners = _owners_in(others, table)
        assert not owners & {None, AUTHOR}, f"the site owner is in {table}"
    for table in _OTHER_WRITER_HAS:
        assert WRITER_B in _owners_in(others, table), f"nothing of the other writer's in {table}"
    pages = _pages_of_leaver(before)
    followers = {r["user_id"] for r in before["author_follows"] if r["author_id"] in pages}
    assert followers == {AUTHOR, WRITER_B}
    own = [r for r in before["author_follows"] if r["user_id"] == WRITER]
    assert len(own) == 2

    gone = await _go(way, writer, login)

    assert gone.status_code == 204, gone.text
    left = {needle: await rows_mentioning(db_session, [needle]) for needle in _SEEDED}
    # the account id: after the notice only in the marker, after leaving only with their reading
    # and the record that they were stopped
    kept = {**_READER_DATA, "writing_stops": 1}
    assert left.pop(WRITER) == ({"deleted_accounts": 1} if way == "注销" else kept)
    assert left == dict.fromkeys(left, {})
    now = await stored_rows(db_session)
    # `leavers` takes them out of the comparison below, so that they are gone is said here
    assert [r for r in now["author_follows"] if r["author_id"] in pages] == []
    # whom they follow is their reading: kept as it was by leaving, gone with the account
    mine = [r for r in now["author_follows"] if r["user_id"] == WRITER]
    assert sorted(mine, key=str) == ([] if way == "注销" else sorted(own, key=str))
    after = _without(now, leavers)
    # what leaving itself adds: the address readers saw, and the marker of a deleted account
    after["retired_handles"] = [r for r in after["retired_handles"] if r["handle"] != "linyi"]
    after["deleted_accounts"] = [r for r in after["deleted_accounts"] if r["user_id"] != WRITER]
    assert after == others


async def test_离开后审核记录一条不剩__中途失败后重发(
    app: FastAPI, login: httpx.AsyncClient, db_session: AsyncSession
) -> None:
    await _seed(db_session)
    before = await stored_rows(db_session)
    engine = app.state.session_factory.kw["bind"].sync_engine
    statements: list[str] = []
    failing = 0

    def fail(_conn: object, _cursor: object, statement: str, *_: object) -> None:
        statements.append(" ".join(statement.split()[:3]))
        if len(statements) == failing:
            raise RuntimeError("database gone")

    failed = set()
    event.listen(engine, "before_cursor_execute", fail)
    try:
        # the first statement of the notice fails, then the second, until none is left to fail
        for failing in range(1, 60):
            statements.clear()
            response = await _notify(login)
            if len(statements) < failing:
                break
            failed.add(statements[failing - 1])
            assert not response.is_success, statements[failing - 1]
            assert await stored_rows(db_session) == before, statements[failing - 1]
    finally:
        event.remove(engine, "before_cursor_execute", fail)

    # each thing the notice writes has had its turn to fail
    assert failed >= {
        "DELETE FROM post_likes",
        "DELETE FROM post_favorites",
        "DELETE FROM readers",
        "DELETE FROM writing_stops",
        "DELETE FROM author_follows",
        "INSERT INTO deleted_accounts",
        "DELETE FROM post_reviews",
        "DELETE FROM post_view_counts",
        "UPDATE posts SET",
        "UPDATE post_working_copies SET",
        "UPDATE media SET",
        "INSERT INTO retired_handles",
        "DELETE FROM author_profiles",
        "DELETE FROM authors",
    }
    assert response.status_code == 204, response.text
    clean = await stored_rows(db_session)
    assert await rows_mentioning(db_session, [WRITER]) == {"deleted_accounts": 1}
    unseen = [PEN_NAME, _NEW_NAME, BIO, _NEW_BIO, _PROFILE_REASON, _POST_REASON, _UNSEEN]
    unseen.append(_GUIDELINES)
    assert await rows_mentioning(db_session, unseen) == {}

    assert (await _notify(login)).status_code == 204
    assert await stored_rows(db_session) == clean


# -- two things that arrive together (design: 两件同时到达，最后留下什么) --


async def _waiting_post(session: AsyncSession) -> uuid.UUID:
    """The writer's only post, never public, waiting; the submission's id."""
    await seed_writer(session)
    copy = working_copy(WRITER)
    copy.body_markdown = _UNSEEN
    session.add(copy)
    await session.flush()
    submission = uuid.uuid4()
    session.add(
        PostReview(
            post_id=copy.id,
            user_id=WRITER,
            submission_id=submission,
            state="pending",
            version=copy.version,
            submitted_at=AT,
        )
    )
    await session.commit()
    return submission


@pytest.mark.parametrize("way", WAYS)
@pytest.mark.parametrize("leave_first", [True, False], ids=["离开在前", "通过在前"])
async def test_离开与站长处理同时到达__离开与通过文章(
    writer: httpx.AsyncClient,
    owner: httpx.AsyncClient,
    login: httpx.AsyncClient,
    db_session: AsyncSession,
    way: str,
    leave_first: bool,
) -> None:
    submission = await _waiting_post(db_session)
    approve = owner.post(
        f"{_ADMIN}/reviews/{submission}/approve",
        json={"profileSeen": seen_of("linyi", PEN_NAME, BIO)},
    )
    leave = _go(way, writer, login)

    responses = await overlapped(
        db_session, *((leave, approve) if leave_first else (approve, leave))
    )

    left, approved = responses if leave_first else reversed(responses)
    assert left.status_code == 204, left.text
    shown = await login.get("/api/v1/posts/kept-address")
    kept_address = (await stored_rows(db_session))["retired_handles"]
    assert await rows_mentioning(db_session, [PEN_NAME, BIO]) == {}
    if leave_first:
        assert (approved.status_code, approved.json()["code"]) == (409, "review_gone")
        assert (shown.status_code, kept_address) == (404, [])
        assert await rows_mentioning(db_session, ["linyi", _UNSEEN]) == {}
        return
    assert approved.status_code == 200, approved.text
    assert [row["handle"] for row in kept_address] == ["linyi"]
    if way == "保留":
        assert (shown.status_code, shown.json()["author"]) == (200, _FORMER), shown.text
    else:
        assert shown.status_code == 404
        assert await rows_mentioning(db_session, [_UNSEEN]) == {}


@pytest.mark.parametrize("way", WAYS)
@pytest.mark.parametrize("leave_first", [True, False], ids=["离开在前", "通过在前"])
async def test_离开与站长处理同时到达__离开与通过资料(
    writer: httpx.AsyncClient,
    owner: httpx.AsyncClient,
    login: httpx.AsyncClient,
    db_session: AsyncSession,
    way: str,
    leave_first: bool,
) -> None:
    await seed_writer(db_session)
    await make_post(db_session, "mine", published_at=AT, user_id=WRITER)
    saved = await writer.put(f"{_ADMIN}/profile", json={"name": _NEW_NAME, "bio": BIO})
    assert saved.status_code == 200, saved.text
    (item,) = (await owner.get(f"{_ADMIN}/profile-reviews")).json()["items"]
    approve = owner.post(
        f"{_ADMIN}/profile-reviews/approve",
        json={"profileId": item["profileId"], "seen": item["seen"]},
    )
    leave = _go(way, writer, login)

    responses = await overlapped(
        db_session,
        *((leave, approve) if leave_first else (approve, leave)),
        table="author_profiles",
    )

    left, approved = responses if leave_first else reversed(responses)
    assert left.status_code == 204, left.text
    if leave_first:
        assert (approved.status_code, approved.json()["code"]) == (409, "review_gone")
    else:
        assert approved.status_code == 204, approved.text
    assert await rows_mentioning(db_session, [_NEW_NAME, PEN_NAME, BIO]) == {}
    shown = await login.get("/api/v1/posts/mine")
    if way == "保留":
        assert (shown.status_code, shown.json()["author"]) == (200, _FORMER), shown.text
    else:
        assert shown.status_code == 404, shown.text


@pytest.mark.parametrize("leave_first", [True, False], ids=["退出在前", "注销在前"])
async def test_离开与站长处理同时到达__保留退出与注销(
    writer: httpx.AsyncClient,
    login: httpx.AsyncClient,
    db_session: AsyncSession,
    leave_first: bool,
) -> None:
    await seed_writer(db_session)
    post = await make_post(db_session, "mine", published_at=AT, body="公开的正文", user_id=WRITER)
    db_session.add(working_copy(WRITER, id=post.id))
    await db_session.commit()
    await add_reviews(db_session, WRITER, body=_UNSEEN, reason=_POST_REASON)
    leave, notice = _go("保留", writer, login), _notify(login)

    # the first is held at its last statement, on the list row, and the second waits for it
    responses = await overlapped(
        db_session, *((leave, notice) if leave_first else (notice, leave)), table="authors"
    )

    left, noticed = responses if leave_first else reversed(responses)
    assert noticed.status_code == 204, noticed.text
    shown = await login.get("/api/v1/posts/mine")
    if leave_first:
        assert left.status_code == 204, left.text
        assert (shown.status_code, shown.json()["author"]) == (200, _FORMER), shown.text
    else:
        assert (left.status_code, left.json()["code"]) == (401, "unauthenticated"), left.text
        assert shown.status_code == 404
    assert await rows_mentioning(db_session, [WRITER]) == {"deleted_accounts": 1}
    unseen = [PEN_NAME, BIO, _POST_REASON, _UNSEEN]
    assert await rows_mentioning(db_session, unseen) == {}


# -- a stopped writer --


@pytest.mark.parametrize("way", WAYS)
async def test_离开后审核记录一条不剩__被停写的人(
    app: FastAPI,
    writer: httpx.AsyncClient,
    login: httpx.AsyncClient,
    db_session: AsyncSession,
    bucket: Any,
    way: str,
) -> None:
    await _seed_public(db_session)
    for image in (await db_session.scalars(select(Media))).all():
        bucket.put_object(Bucket=BUCKET, Key=_names(image)[0], Body=b"x")
    # so that a time near the stop can only be one written from here on
    await age_times(db_session, timedelta(days=7))
    async with app.state.session_factory() as session:
        stopped_at = await stop_writing(session, WRITER, datetime.now(UTC))
        await session.commit()
    assert stopped_at is not None

    gone = await _go(way, writer, login)

    assert gone.status_code == 204, gone.text
    await _sweep(app)
    rows = await stored_rows(db_session)
    # the account id and when: the whole record, and after the notice not even that
    assert rows["writing_stops"] == (
        [] if way == "注销" else [{"user_id": WRITER, "stopped_at": stopped_at}]
    )
    assert await rows_mentioning(db_session, [WRITER]) == (
        {"deleted_accounts": 1} if way == "注销" else {"writing_stops": 1}
    )
    times = await stored_times(db_session)
    checked = {(table, column) for table, column, _ in times}
    assert {("media", "deleted_at"), ("media", "object_removed_at")} <= checked
    # no time that leaving wrote says which content was of the account that was stopped then
    near = [
        (table, column, at)
        for table, column, at in times
        if table not in ("writing_stops", "deleted_accounts")
        and not _coarse(at)
        and abs(at - stopped_at) < timedelta(minutes=1)
    ]
    assert near == []


@pytest.mark.parametrize("what", ["文章", "资料"])
@pytest.mark.parametrize("stop_first", [True, False], ids=["停写在前", "通过在前"])
async def test_离开与站长处理同时到达__停写与通过(
    app: FastAPI,
    writer: httpx.AsyncClient,
    owner: httpx.AsyncClient,
    db_session: AsyncSession,
    stop_first: bool,
    what: str,
) -> None:
    submission = await _waiting_post(db_session)
    if what == "文章":
        approve = owner.post(
            f"{_ADMIN}/reviews/{submission}/approve",
            json={"profileSeen": seen_of("linyi", PEN_NAME, BIO)},
        )
        table = "post_working_copies"
    else:
        # a new name waits only where readers see the old one
        await make_post(db_session, "mine", published_at=AT, user_id=WRITER)
        saved = await writer.put(f"{_ADMIN}/profile", json={"name": _NEW_NAME, "bio": BIO})
        assert saved.status_code == 200, saved.text
        (item,) = (await owner.get(f"{_ADMIN}/profile-reviews")).json()["items"]
        approve = owner.post(
            f"{_ADMIN}/profile-reviews/approve",
            json={"profileId": item["profileId"], "seen": item["seen"]},
        )
        table = "author_profiles"
    stop = _stop(app)

    answers = await overlapped(
        db_session,
        *((stop, approve) if stop_first else (approve, stop)),
        table="writing_stops" if stop_first else table,
    )

    stopped, approved = answers if stop_first else reversed(answers)
    assert stopped == _NOW
    assert approved.status_code == (200 if what == "文章" else 204), approved.text
    rows = await stored_rows(db_session)
    assert rows["writing_stops"] == [{"user_id": WRITER, "stopped_at": _NOW}]
    if what == "文章":
        assert [(p["user_id"], p["status"]) for p in rows["posts"]] == [(WRITER, "published")]
    else:
        assert [row["name"] for row in rows["author_profiles"]] == [_NEW_NAME]


# -- leaving and starting to write (test_writing_races.py has the rest) --


async def _start_as(client: httpx.AsyncClient, handle: str) -> httpx.Response:
    return await client.post("/api/v1/me/writing", json={**_FORM, "handle": handle})


async def _together(
    session: AsyncSession, first: Any, second: Any, *, leave_first: bool
) -> tuple[httpx.Response, httpx.Response]:
    """Both let in while the account is held, and on in the order given: leaving's answer, then
    the other's."""
    await lock_account(session, WRITER)
    answers = await overlapped(session, *((first, second) if leave_first else (second, first)))
    left, other = answers if leave_first else reversed(answers)
    return left, other


def _owned_by_writer(rows: Rows) -> list[str]:
    content = ("posts", "post_working_copies", "media", "author_profiles", "authors")
    return [table for table in content for row in rows[table] if row["user_id"] == WRITER]


@pytest.mark.parametrize("way", WAYS)
@pytest.mark.parametrize("leave_first", [True, False], ids=["离开在前", "开始在前"])
async def test_离开与站长处理同时到达__离开与开始写作(
    writer: httpx.AsyncClient,
    login: httpx.AsyncClient,
    db_session: AsyncSession,
    way: str,
    leave_first: bool,
) -> None:
    await _seed_public(db_session)  # a public post, a draft and an image, at linyi

    left, started = await _together(
        db_session,
        _go(way, writer, login),
        _start_as(writer, "linyi"),
        leave_first=leave_first,
    )

    assert left.status_code == 204, left.text
    if not leave_first:
        # a writer still: told of the profile there is, and then left as ever
        assert (started.status_code, started.json()["handle"]) == (200, "linyi"), started.text
    elif way == "注销":
        assert (started.status_code, started.json()["code"]) == (401, "unauthenticated")
    else:
        # the address readers saw is not given out again, not to the same account either
        assert started.status_code == 400, started.text
        assert "handle_retired" in started.text
    rows = await stored_rows(db_session)
    assert _owned_by_writer(rows) == []
    # nowhere else either: only the marker after the notice, and nothing after leaving
    assert await rows_mentioning(db_session, [WRITER]) == (
        {"deleted_accounts": 1} if way == "注销" else {}
    )
    assert [row["handle"] for row in rows["retired_handles"]] == ["linyi"]

    if leave_first and way != "注销":
        # a new account with nothing in it
        again = await _start_as(writer, "linyi-2")
        assert again.status_code == 201, again.text
        rows = await stored_rows(db_session)
        assert _owned_by_writer(rows) == ["author_profiles", "authors"]


@pytest.mark.parametrize("way", ["删除", "保留"])
async def test_离开与站长处理同时到达__离开与开始写作_没公开过的地址(
    writer: httpx.AsyncClient,
    login: httpx.AsyncClient,
    db_session: AsyncSession,
    way: str,
) -> None:
    await seed_writer(db_session)
    db_session.add(working_copy(WRITER))
    await db_session.commit()

    left, started = await _together(
        db_session, _go(way, writer, login), _start_as(writer, "linyi"), leave_first=True
    )

    assert left.status_code == 204, left.text
    assert (started.status_code, started.json()["handle"]) == (201, "linyi"), started.text
    rows = await stored_rows(db_session)
    assert _owned_by_writer(rows) == ["author_profiles", "authors"]
    assert rows["retired_handles"] == []


@pytest.mark.parametrize("way", ["删除", "保留"])
@pytest.mark.parametrize("leave_first", [True, False], ids=["离开在前", "开始在前"])
async def test_离开与站长处理同时到达__离开与开始写作_被停写(
    app: FastAPI,
    writer: httpx.AsyncClient,
    login: httpx.AsyncClient,
    db_session: AsyncSession,
    way: str,
    leave_first: bool,
) -> None:
    await _seed_public(db_session)
    assert await _stop(app) == _NOW

    left, started = await _together(
        db_session,
        _go(way, writer, login),
        _start_as(writer, "linyi-2"),
        leave_first=leave_first,
    )

    assert left.status_code == 204, left.text
    assert (started.status_code, started.json()["code"]) == (403, "writing_stopped"), started.text
    rows = await stored_rows(db_session)
    assert rows["writing_stops"] == [{"user_id": WRITER, "stopped_at": _NOW}]
    assert _owned_by_writer(rows) == []
    assert await rows_mentioning(db_session, [WRITER]) == {"writing_stops": 1}

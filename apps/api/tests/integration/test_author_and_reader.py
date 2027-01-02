"""One account with content of its own and reactions, and readers' reactions on content that goes:
both sides of an account together (author-data, reader-data, post-reactions)."""

from __future__ import annotations

import asyncio
import uuid
from collections.abc import AsyncIterator
from contextlib import AsyncExitStack
from datetime import UTC, datetime

import httpx
import pytest
from fastapi import FastAPI
from sqlalchemy import select, text
from sqlalchemy.ext.asyncio import AsyncSession, create_async_engine

from app.content.authors.models import AuthorProfile
from app.content.follows.models import AuthorFollow
from app.content.interactions.models import PostFavorite, PostLike
from app.content.models import Post
from app.core.account_events import AccountCleanup
from app.core.quota import KeyedWindowCounter
from app.core.readers import Reader, lock_account
from app.core.readers.models import DeletedAccount
from tests.auth_keys import sign
from tests.integration.admin_client import (
    AUTHOR,
    KEY,
    STRANGER,
    WRITER,
    WRITER_B,
    add_writer,
    admin_client,
    build_app,
    same_app_client,
)
from tests.integration.author_content import (
    AT,
    OWNED,
    PEN_NAME,
    SITE_OWNED,
    Rows,
    add_reviews,
    image_row,
    rows_of,
    seed_others,
    seed_writer,
    stored_rows,
    take_deletion_markers,
    working_copy,
)
from tests.integration.overlap import overlapped
from tests.integration.posts_factory import make_post, make_profile

_NOTICES = "/api/v1/internal/account-events"
_LEAVE = "/api/v1/admin/my-data/leave"
_FAVORITES = "/api/v1/me/favorites"
_CLICKS = "/api/v1/me/reactions"
_FOLLOWS = "/api/v1/me/follows"
_REACTIONS = ("post_likes", "post_favorites")
_FAN = STRANGER  # reads, likes and keeps; writes nothing


@pytest.fixture
def app(postgres_url: str) -> FastAPI:
    return build_app(
        postgres_url,
        reactions_enabled=True,
        author_profiles_enabled=True,
        author_follows_enabled=True,
    )


@pytest.fixture
async def login_service(app: FastAPI, postgres_url: str) -> AsyncIterator[httpx.AsyncClient]:
    """Keeps the app running; no cookie and no Origin, as the login service calls."""
    async with admin_client(postgres_url, app=app, cookie=None, origin=None) as client:
        yield client


@pytest.fixture
async def signed_in(
    app: FastAPI, login_service: httpx.AsyncClient
) -> AsyncIterator[dict[str, httpx.AsyncClient]]:
    async with AsyncExitStack() as stack:
        yield {
            sub: await stack.enter_async_context(same_app_client(app, sub=sub))
            for sub in (WRITER, WRITER_B, _FAN, AUTHOR)
        }


async def _notify(client: httpx.AsyncClient, account_id: str) -> httpx.Response:
    notice = sign(KEY, "admin", aud="blog-events", type="account.deleted", sub=account_id, jti="e")
    return await client.post(_NOTICES, headers={"Authorization": f"Bearer {notice}"})


async def _react(session: AsyncSession, user_id: str, *slugs: str) -> None:
    """The account as a reader who likes and keeps each of these posts."""
    session.add(Reader(user_id=user_id, nickname=f"昵称{user_id}"))
    for slug in slugs:
        post_id = await session.scalar(select(Post.id).where(Post.title == slug))
        assert post_id
        session.add_all(
            [
                PostLike(post_id=post_id, user_id=user_id),
                PostFavorite(post_id=post_id, user_id=user_id),
            ]
        )
    await session.commit()


async def _seed(session: AsyncSession) -> dict[str, uuid.UUID]:
    """The owner, a writer and a reader with reactions, the writer's own post among those marked;
    the ids of the writer's posts."""
    await seed_others(session)
    await seed_writer(session)
    live = await make_post(session, "hello", published_at=AT, body="正文", user_id=WRITER)
    off = await make_post(session, "off", status="unpublished", published_at=AT, user_id=WRITER)
    ids = {"hello": live.id, "off": off.id}
    session.add_all([working_copy(WRITER, id=live.id), image_row(WRITER)])
    await session.commit()
    await add_reviews(session, WRITER)
    await _react(session, WRITER, "hello", "curry-live", "yi-live")
    await _react(session, _FAN, "hello", "off", "curry-live", "yi-live")
    await _react(session, AUTHOR, "hello", "yi-live")
    return ids


def _assert_both_gone(rows: Rows) -> None:
    assert take_deletion_markers(rows) == [WRITER]
    for secret in (WRITER, PEN_NAME):
        assert secret not in repr(rows)


# -- one notice, both sides --


async def test_账号注销后处理作者内容__一次通知读者数据与作者内容都清(
    login_service: httpx.AsyncClient, db_session: AsyncSession
) -> None:
    await _seed(db_session)
    before = await stored_rows(db_session)
    assert all(rows_of(before, WRITER)[name] for name in OWNED)
    assert all(WRITER in repr(before[name]) for name in ("readers", *_REACTIONS))

    assert (await _notify(login_service, WRITER)).status_code == 204

    _assert_both_gone(await stored_rows(db_session))


@pytest.mark.parametrize("swapped", [False, True], ids=["登记次序", "次序调换"])
@pytest.mark.parametrize("failing", [0, 1], ids=["先跑的失败", "后跑的失败"])
async def test_账号注销后处理作者内容__任一边失败都不提交_重发后完成(
    app: FastAPI,
    login_service: httpx.AsyncClient,
    db_session: AsyncSession,
    failing: int,
    swapped: bool,
) -> None:
    await _seed(db_session)
    before = await stored_rows(db_session)
    cleanups: list[AccountCleanup] = app.state.account_cleanups
    assert len(cleanups) == 2
    if swapped:
        cleanups.reverse()
    real = cleanups[failing]

    async def broken(session: AsyncSession, account_id: str) -> None:
        await real(session, account_id)  # all of its statements ran, and nothing is committed
        raise RuntimeError("database gone")

    cleanups[failing] = broken
    assert (await _notify(login_service, WRITER)).status_code == 500
    assert await stored_rows(db_session) == before

    cleanups[failing] = real
    assert (await _notify(login_service, WRITER)).status_code == 204
    _assert_both_gone(await stored_rows(db_session))


async def test_站长的内容不受退出与注销影响__站长账号的通知只清其读者数据(
    login_service: httpx.AsyncClient, db_session: AsyncSession
) -> None:
    await _seed(db_session)
    before = await stored_rows(db_session)
    owner = rows_of(before, None)
    assert all(owner[name] for name in SITE_OWNED)

    assert (await _notify(login_service, AUTHOR)).status_code == 204

    after = await stored_rows(db_session)
    assert take_deletion_markers(after) == [AUTHOR]
    assert AUTHOR not in repr(after)
    for name in OWNED | {"post_slugs", "post_view_counts"}:
        assert after[name] == before[name], name
    # of what readers keep, only the owner's own went
    for name in ("readers", *_REACTIONS):
        assert after[name] == [row for row in before[name] if row["user_id"] != AUTHOR], name


# -- what readers marked on content that goes --


async def _remove_content(
    way: str, login_service: httpx.AsyncClient, writer: httpx.AsyncClient
) -> None:
    if way == "注销":
        done = await _notify(login_service, WRITER)
    else:
        leave = {"keepPublished": way == "保留退出", "confirm": True}
        done = await writer.post(_LEAVE, json=leave)
    assert done.status_code == 204, done.text


@pytest.mark.parametrize("way", ["删除退出", "注销", "保留退出"])
async def test_作者内容删除后的点赞与收藏__不再公开但照读者数据的期限保存(
    login_service: httpx.AsyncClient,
    signed_in: dict[str, httpx.AsyncClient],
    db_session: AsyncSession,
    way: str,
) -> None:
    ids = await _seed(db_session)
    before = await stored_rows(db_session)
    fan = signed_in[_FAN]
    assert (await fan.get("/api/v1/posts/hello/likes")).json() == {"likes": 3}
    assert (await fan.get(_FAVORITES)).json()["total"] == 3  # "off" is not published

    await _remove_content(way, login_service, signed_in[WRITER])

    after = await stored_rows(db_session)
    # not a field of anybody else's changes; the writer's own go with the account only
    for name in ("readers", *_REACTIONS):
        gone = WRITER if way == "注销" else None
        assert after[name] == [row for row in before[name] if row["user_id"] != gone], name
    marked = {(row["user_id"], row["post_id"]) for row in after["post_favorites"]}
    assert {(_FAN, ids["hello"]), (_FAN, ids["off"]), (AUTHOR, ids["hello"])} <= marked

    kept = ["hello"] if way == "保留退出" else []
    likes = await fan.get("/api/v1/posts/hello/likes")
    assert (likes.status_code, likes.json().get("likes")) == ((200, 3) if kept else (404, None))
    mine = await fan.get(_FAVORITES)
    assert mine.status_code == 200
    listed = sorted(item["slug"] for item in mine.json()["items"])
    assert listed == ["curry-live", *kept, "yi-live"]
    assert mine.json()["total"] == len(listed)
    exported = await fan.get("/api/v1/me/export")
    assert "已删除" not in exported.text
    for kind in ("likes", "favorites"):
        # all four are there; what is not published has neither address nor title
        found = [(item["slug"], item["title"]) for item in exported.json()[kind]]
        named = [(slug, slug) for slug in listed]
        assert sorted(pair for pair in found if pair[0]) == named
        assert [pair for pair in found if not pair[0]] == [(None, None)] * (4 - len(named))


@pytest.mark.parametrize("erased_by", ["删除自己的数据", "注销"])
@pytest.mark.parametrize("way", ["删除退出", "注销"])
async def test_作者内容删除后的点赞与收藏__读者删除自己的数据或注销时跟着删掉(
    login_service: httpx.AsyncClient,
    signed_in: dict[str, httpx.AsyncClient],
    db_session: AsyncSession,
    way: str,
    erased_by: str,
) -> None:
    await _seed(db_session)
    await _remove_content(way, login_service, signed_in[WRITER])
    before = await stored_rows(db_session)
    assert _FAN in repr(before["post_likes"])

    if erased_by == "注销":
        answer = await _notify(login_service, _FAN)
    else:
        answer = await signed_in[_FAN].delete("/api/v1/me/data")

    assert answer.status_code == 204
    after = await stored_rows(db_session)
    for name in ("readers", *_REACTIONS):
        assert after[name] == [row for row in before[name] if row["user_id"] != _FAN], name


@pytest.mark.parametrize("way", ["删除退出", "保留退出"])
async def test_退出写作__不动本人的读者数据_注销时才删(
    login_service: httpx.AsyncClient,
    signed_in: dict[str, httpx.AsyncClient],
    db_session: AsyncSession,
    way: str,
) -> None:
    ids = await _seed(db_session)
    before = await stored_rows(db_session)
    writer = signed_in[WRITER]

    await _remove_content(way, login_service, writer)

    after = await stored_rows(db_session)
    for name in ("readers", *_REACTIONS):
        assert after[name] == before[name], name
        assert WRITER in repr(after[name])
    # one of them on a post of the writer's own
    assert (WRITER, ids["hello"]) in {(r["user_id"], r["post_id"]) for r in after["post_likes"]}
    assert not any(rows_of(after, WRITER).values())  # and nothing in the author data
    mine = await writer.get(_FAVORITES)
    assert (mine.status_code, mine.json()["total"]) == (200, 3 if way == "保留退出" else 2)

    assert (await _notify(login_service, WRITER)).status_code == 204
    _assert_both_gone(await stored_rows(db_session))


# -- none waits for another for ever --


@pytest.mark.parametrize("action", ["like", "favorite"])
async def test_作者内容删除后的点赞与收藏__退出不等读者还没结束的点击(
    signed_in: dict[str, httpx.AsyncClient], db_session: AsyncSession, action: str
) -> None:
    await seed_writer(db_session)
    await make_post(db_session, "hello", published_at=AT, user_id=WRITER)
    table = "post_likes" if action == "like" else "post_favorites"
    waiting = text("SELECT count(*) FROM pg_locks WHERE NOT granted")

    # the click is held at its insert
    await db_session.execute(text(f"LOCK TABLE {table} IN SHARE MODE"))
    clicked = asyncio.ensure_future(
        signed_in[_FAN].post(_CLICKS, json={"slug": "hello", "kind": action, "on": True})
    )
    for _ in range(1000):  # about ten seconds
        if (await db_session.execute(waiting)).scalar_one():
            break
        await asyncio.sleep(0.01)
    else:
        pytest.fail("the click never waited")
    async with asyncio.timeout(10):
        leave = {"keepPublished": False, "confirm": True}
        left = await signed_in[WRITER].post(_LEAVE, json=leave)
    await db_session.commit()

    assert (left.status_code, (await clicked).status_code) == (204, 200)
    # kept as any other, and as little public
    assert [row["user_id"] for row in (await stored_rows(db_session))[table]] == [_FAN]
    assert (await signed_in[_FAN].get("/api/v1/posts/hello/likes")).status_code == 404
    assert (await signed_in[_FAN].get(_FAVORITES)).json()["total"] == 0


async def test_账号注销后处理作者内容__互相点过赞的两位作者同时注销(
    login_service: httpx.AsyncClient, db_session: AsyncSession
) -> None:
    await _seed(db_session)
    await _react(db_session, WRITER_B, "hello", "curry-live")

    # both really overlap: neither has committed when the other does its erasing
    responses = await overlapped(
        db_session,
        _notify(login_service, WRITER),
        _notify(login_service, WRITER_B),
        table="deleted_accounts",
    )

    assert [r.status_code for r in responses] == [204, 204]
    rows = await stored_rows(db_session)
    assert sorted(take_deletion_markers(rows)) == [WRITER, WRITER_B]
    assert WRITER not in repr(rows) and WRITER_B not in repr(rows)


async def _follow_each_other(session: AsyncSession) -> None:
    """WRITER and WRITER_B, who both have a profile, each follow the other."""
    for follower, followed in ((WRITER, WRITER_B), (WRITER_B, WRITER)):
        author_id = await session.scalar(
            select(AuthorProfile.id).where(AuthorProfile.user_id == followed)
        )
        assert author_id
        session.add(AuthorFollow(user_id=follower, author_id=author_id))
    await session.commit()


async def test_账号注销后处理作者内容__互相关注的两位作者同时注销(
    login_service: httpx.AsyncClient, db_session: AsyncSession
) -> None:
    await _seed(db_session)
    await _follow_each_other(db_session)

    # each would have erased its own follow, which the other's profile takes along, before
    # either goes on
    responses = await overlapped(
        db_session,
        _notify(login_service, WRITER),
        _notify(login_service, WRITER_B),
        table="deleted_accounts",
    )

    assert [r.status_code for r in responses] == [204, 204], [r.text for r in responses]
    rows = await stored_rows(db_session)
    assert rows["author_follows"] == []
    assert sorted(take_deletion_markers(rows)) == [WRITER, WRITER_B]
    assert WRITER not in repr(rows) and WRITER_B not in repr(rows)


@pytest.mark.parametrize("notice_first", [True, False], ids=["通知在前", "退出在前"])
async def test_账号注销后处理作者内容__关注着对方的作者同时退出(
    login_service: httpx.AsyncClient,
    signed_in: dict[str, httpx.AsyncClient],
    db_session: AsyncSession,
    notice_first: bool,
) -> None:
    await _seed(db_session)
    await _follow_each_other(db_session)
    notice = _notify(login_service, WRITER)
    leave = signed_in[WRITER_B].post(_LEAVE, json={"keepPublished": False, "confirm": True})

    responses = await overlapped(
        db_session, *((notice, leave) if notice_first else (leave, notice)), table="authors"
    )

    assert [r.status_code for r in responses] == [204, 204], [r.text for r in responses]
    rows = await stored_rows(db_session)
    assert rows["author_follows"] == []
    assert take_deletion_markers(rows) == [WRITER]


async def _waiting_for_locks(
    session: AsyncSession, requests: int, unless_done: asyncio.Future[httpx.Response] | None = None
) -> None:
    waiting = text("SELECT count(*) FROM pg_locks WHERE NOT granted")
    for _ in range(1000):  # about ten seconds
        if unless_done and unless_done.done():
            return
        if (await session.execute(waiting)).scalar_one() == requests:
            return
        await asyncio.sleep(0.01)
    pytest.fail("the requests never waited")


async def _follows(session: AsyncSession, *pairs: tuple[str, uuid.UUID]) -> None:
    """Stored one after another, so that the table holds them in this order."""
    for user_id, author_id in pairs:
        session.add(AuthorFollow(user_id=user_id, author_id=author_id))
        await session.commit()


async def test_账号注销后处理作者内容__注销_退出_删除自己的数据三方同时(
    login_service: httpx.AsyncClient,
    signed_in: dict[str, httpx.AsyncClient],
    db_session: AsyncSession,
) -> None:
    await _seed(db_session)
    await make_profile(db_session, "sanri", "三日", user_id=_FAN)
    ids = {
        user_id: author_id
        for author_id, user_id in await db_session.execute(
            select(AuthorProfile.id, AuthorProfile.user_id)
        )
    }
    a, b, c = WRITER, WRITER_B, _FAN
    # the order in the table is what made each of the three wait for the next one
    pairs = ((c, a), (c, b), (a, b), (a, c), (b, a), (b, c))
    await _follows(db_session, *((who, ids[whom]) for who, whom in pairs))

    responses = await overlapped(
        db_session,
        _notify(login_service, a),
        signed_in[b].post(_LEAVE, json={"keepPublished": False, "confirm": True}),
        signed_in[c].delete("/api/v1/me/data"),
        table="deleted_accounts",
    )

    assert [r.status_code for r in responses] == [204, 204, 204], [r.text for r in responses]
    rows = await stored_rows(db_session)
    assert [(row["user_id"], row["author_id"]) for row in rows["author_follows"]] == [(b, ids[c])]


async def test_账号注销后处理作者内容__一条注销卡住时别人照常完成(
    login_service: httpx.AsyncClient,
    signed_in: dict[str, httpx.AsyncClient],
    db_session: AsyncSession,
) -> None:
    await _seed(db_session)
    await lock_account(db_session, WRITER)  # this one account's, and nothing else
    stuck = asyncio.ensure_future(_notify(login_service, WRITER))
    await _waiting_for_locks(db_session, 1)

    async with asyncio.timeout(10):
        other = await _notify(login_service, _FAN)
        left = await signed_in[WRITER_B].post(
            _LEAVE, json={"keepPublished": False, "confirm": True}
        )
        followed = await signed_in[AUTHOR].put(
            _FOLLOWS, json={"handle": "linyi", "following": True}
        )

    assert not stuck.done()
    assert (other.status_code, left.status_code, followed.status_code) == (204, 204, 200)
    await db_session.commit()
    assert (await stuck).status_code == 204


@pytest.mark.parametrize("way", ["删除退出", "注销"])
async def test_账号注销后处理作者内容__移除作者期间不能新关注他(
    login_service: httpx.AsyncClient,
    signed_in: dict[str, httpx.AsyncClient],
    db_session: AsyncSession,
    way: str,
) -> None:
    await _seed(db_session)
    author_id = await db_session.scalar(
        select(AuthorProfile.id).where(AuthorProfile.user_id == WRITER)
    )
    assert author_id
    await _follows(db_session, (AUTHOR, author_id))
    # the removal is held where it locks the follows
    await db_session.execute(text("SELECT 1 FROM author_follows FOR UPDATE"))
    removal = asyncio.ensure_future(_remove_content(way, login_service, signed_in[WRITER]))
    await _waiting_for_locks(db_session, 1)
    follow = asyncio.ensure_future(
        signed_in[_FAN].put(_FOLLOWS, json={"handle": "linyi", "following": True})
    )
    await _waiting_for_locks(db_session, 2, unless_done=follow)
    await db_session.commit()

    async with asyncio.timeout(30):
        await removal
        assert (await follow).status_code == 404
    assert (await stored_rows(db_session))["author_follows"] == []


@pytest.mark.parametrize(
    "way",
    ["删除自己的数据", "退出写作", "注销", "站长注销", "读者注销", "removed 注销", "departed 注销"],
)
async def test_账号注销后处理作者内容__关注记录按账号与作者的顺序锁住(
    login_service: httpx.AsyncClient,
    signed_in: dict[str, httpx.AsyncClient],
    db_session: AsyncSession,
    postgres_url: str,
    way: str,
) -> None:
    """Whoever erases follows locks them in the one order, so that no two wait for each other."""
    # the removed author's id sorts first: ordering by author alone gives another order
    first, second, third = (uuid.UUID(int=n) for n in (1, 2, 3))
    for author_id, user_id in ((first, WRITER), (second, WRITER_B), (third, "900000000999")):
        db_session.add(
            AuthorProfile(
                id=author_id, user_id=user_id, handle=f"h{author_id.int}", name=f"名{author_id.int}"
            )
        )
    await add_writer(db_session, WRITER)
    own = [(WRITER, second), (WRITER, third)]
    followers = [(AUTHOR, first), (_FAN, first), (WRITER_B, first)]
    assert AUTHOR < _FAN < WRITER < WRITER_B
    if way in ("退出写作", "注销"):
        # what is erased, in (user_id, author_id) order; and what stays
        erased = followers if way == "退出写作" else [*followers[:2], *own, followers[2]]
        kept = own if way == "退出写作" else []
        held = 1 if way == "退出写作" else 2
    else:
        who = {"删除自己的数据": _FAN, "站长注销": AUTHOR, "读者注销": _FAN}.get(
            way, way.split()[0]
        )
        erased, kept, held = [(who, first), (who, second), (who, third)], [], 1
    # stored backwards, so that the table's own order is not the expected one
    await _follows(db_session, *reversed(erased), *kept)
    user_id, author_id = erased[held]
    await db_session.execute(
        select(AuthorFollow)
        .where(AuthorFollow.user_id == user_id, AuthorFollow.author_id == author_id)
        .with_for_update()
    )

    async def erase() -> httpx.Response:
        if way == "删除自己的数据":
            return await signed_in[_FAN].delete("/api/v1/me/data")
        if way == "退出写作":
            leave = {"keepPublished": False, "confirm": True}
            return await signed_in[WRITER].post(_LEAVE, json=leave)
        account = WRITER if way == "注销" else who
        return await _notify(login_service, account)

    request = asyncio.ensure_future(erase())
    await _waiting_for_locks(db_session, 1)
    engine = create_async_engine(postgres_url)
    async with engine.connect() as probe:
        free = await probe.execute(
            text("SELECT user_id, author_id FROM author_follows FOR UPDATE SKIP LOCKED")
        )
        unlocked = {(row.user_id, row.author_id) for row in free}
    await engine.dispose()
    await db_session.commit()

    assert (await request).status_code == 204
    assert unlocked == {*erased[held + 1 :], *kept}
    stored = await stored_rows(db_session)
    assert {(r["user_id"], r["author_id"]) for r in stored["author_follows"]} == set(kept)


@pytest.mark.parametrize("swapped", [False, True], ids=["登记次序", "次序调换"])
async def test_账号注销后处理作者内容__本人正在赞自己的文章(
    app: FastAPI,
    login_service: httpx.AsyncClient,
    signed_in: dict[str, httpx.AsyncClient],
    db_session: AsyncSession,
    swapped: bool,
) -> None:
    await _seed(db_session)
    await make_post(db_session, "second", published_at=AT, user_id=WRITER)
    if swapped:
        app.state.account_cleanups.reverse()

    # the click holds the account's lock and is about to refer to the post, which the notice, its
    # cleanups swapped, has changed by then
    clicked, notified = await overlapped(
        db_session,
        signed_in[WRITER].post(_CLICKS, json={"slug": "second", "kind": "like", "on": True}),
        _notify(login_service, WRITER),
        table="post_likes",
    )

    assert (clicked.status_code, notified.status_code) == (200, 204)
    _assert_both_gone(await stored_rows(db_session))


async def test_账号注销后处理作者内容__通知在前时本人的点击被拒绝(
    login_service: httpx.AsyncClient,
    signed_in: dict[str, httpx.AsyncClient],
    db_session: AsyncSession,
) -> None:
    await _seed(db_session)

    # the notice is held where it writes `authors`, already holding the account's lock
    notified, clicked = await overlapped(
        db_session,
        _notify(login_service, WRITER),
        signed_in[WRITER].post(_CLICKS, json={"slug": "curry-live", "kind": "like", "on": True}),
        table="authors",
    )

    assert (notified.status_code, clicked.status_code) == (204, 401)
    _assert_both_gone(await stored_rows(db_session))


@pytest.mark.parametrize("erase_first", [True, False], ids=["删除在前", "通知在前"])
async def test_账号注销后处理作者内容__本人正在删除自己的读者数据(
    login_service: httpx.AsyncClient,
    signed_in: dict[str, httpx.AsyncClient],
    db_session: AsyncSession,
    erase_first: bool,
) -> None:
    await _seed(db_session)
    await lock_account(db_session, WRITER)
    erase, notice = signed_in[WRITER].delete("/api/v1/me/data"), _notify(login_service, WRITER)

    answers = await overlapped(db_session, *((erase, notice) if erase_first else (notice, erase)))

    assert [r.status_code for r in answers] == [204, 204 if erase_first else 401]
    _assert_both_gone(await stored_rows(db_session))


# -- an account that is gone --


@pytest.mark.parametrize("listed", [True, False], ids=["仍在名单", "已清理"])
async def test_写作接口只对作者开放__注销后每个写作与我的数据接口都拒绝(
    app: FastAPI,
    signed_in: dict[str, httpx.AsyncClient],
    login_service: httpx.AsyncClient,
    db_session: AsyncSession,
    listed: bool,
) -> None:
    await _seed(db_session)
    if listed:
        db_session.add(DeletedAccount(user_id=WRITER))
        await db_session.commit()
    else:
        assert (await _notify(login_service, WRITER)).status_code == 204
    before = await stored_rows(db_session)
    calls = [
        (method, path.replace("{post_id}", str(uuid.uuid4())).replace("{media_id}", "x"))
        for path, operations in app.openapi()["paths"].items()
        if path.startswith("/api/v1/admin/")
        for method in operations
    ]
    my_data = {path for _, path in calls if "/my-data" in path}
    assert my_data == {f"/api/v1/admin/my-data{rest}" for rest in ("", "/export", "/leave")}
    assert len(calls) >= 15

    # the site owner's alone: to every other account, gone or not, there is no such address
    owners = {
        path
        for _, path in calls
        if f"{path}/".startswith(
            (
                "/api/v1/admin/reviews/",
                "/api/v1/admin/profile-reviews/",
                "/api/v1/admin/site/",
            )
        )
    }
    assert "/api/v1/admin/site" in owners and "/api/v1/admin/reviews" in owners
    assert "/api/v1/admin/profile-reviews/approve" in owners

    for method, path in calls:
        response = await signed_in[WRITER].request(method, path)
        refused = (404, None) if path in owners else (401, "unauthenticated")
        assert (response.status_code, response.json().get("code")) == refused, path
    assert await stored_rows(db_session) == before


# -- counts kept by account id --


async def test_账号注销后处理作者内容__按账号计次的计数器都已登记且注销即忘(
    app: FastAPI, login_service: httpx.AsyncClient, db_session: AsyncSession
) -> None:
    kept = {k: v for k, v in app.state._state.items() if isinstance(v, KeyedWindowCounter)}
    # by network address, not by account; a new counter has to be looked at when it arrives
    assert kept.pop("view_address_rate") not in app.state.account_counters
    assert set(kept) == {
        "export_counts",
        "export_rate",
        "profile_rate",
        "reaction_minute_rate",
        "reaction_daily_rate",
        "follow_minute_rate",
        "follow_daily_rate",
        "start_rate",
        "submit_rate",
        "write_rate",
    }
    registered = app.state.account_counters
    assert {id(counter) for counter in kept.values()} == {id(counter) for counter in registered}
    for counter in kept.values():
        counter.take(WRITER, datetime.now(UTC))
        counter.take(WRITER_B, datetime.now(UTC))
    await add_writer(db_session, WRITER)

    assert (await _notify(login_service, WRITER)).status_code == 204

    assert {name: list(counter._counters) for name, counter in kept.items()} == {
        name: [WRITER_B] for name in kept
    }

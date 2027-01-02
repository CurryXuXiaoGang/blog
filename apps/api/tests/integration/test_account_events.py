"""Account deletion notices from the login service (integration-curryxu)."""

from __future__ import annotations

import logging
import time
from collections.abc import AsyncIterator, Callable, Iterator
from contextlib import AbstractAsyncContextManager
from datetime import UTC, datetime, timedelta

import httpx
import pytest
from fastapi import FastAPI
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from app.content.author_data import repositories, service
from app.content.interactions.cleanup import erase_deleted_account
from app.core.writers import WritingStop
from tests.auth_keys import jwks, make_keypair, sign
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
    same_app_client,
    token,
)
from tests.integration.author_content import (
    AT,
    BIO,
    OWNED,
    PEN_NAME,
    SITE_OWNED,
    Rows,
    add_reviews,
    assert_address_free,
    image_row,
    rows_of,
    seed_others,
    seed_writer,
    stored_rows,
    take_deletion_markers,
    view_counts_of,
    working_copy,
)
from tests.integration.posts_factory import make_post, make_profile

_URL = "/api/v1/internal/account-events"
_SUB = "900000000789"
_JTI = "event-5f0c2a9e"
_OTHER_KEY, _ = make_keypair("admin")


def _event(kid: str = "admin", **claims: object) -> str:
    merged = {"aud": "blog-events", "type": "account.deleted", "sub": _SUB, "jti": _JTI, **claims}
    return sign(KEY, kid, **merged)


def _bearer(value: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {value}"}


def _notices(postgres_url: str, app: FastAPI) -> AbstractAsyncContextManager[httpx.AsyncClient]:
    # the login service calls from its server: no browser cookie, no Origin
    return admin_client(postgres_url, app=app, cookie=None, origin=None)


@pytest.fixture(autouse=True)
def _restore_log_level() -> Iterator[None]:
    level = logging.getLogger().level
    yield
    logging.getLogger().setLevel(level)


@pytest.fixture
async def _drop_probe(db_session: AsyncSession) -> AsyncIterator[None]:
    yield
    await db_session.rollback()
    await db_session.execute(text("DROP TABLE IF EXISTS account_probe"))
    await db_session.commit()


async def _write(session: AsyncSession, note: str) -> None:
    await session.execute(text("CREATE TABLE IF NOT EXISTS account_probe (note text)"))
    await session.execute(text("INSERT INTO account_probe VALUES (:note)"), {"note": note})


async def test_接收账号注销通知__合格通知与同一通知重复到达(postgres_url: str) -> None:
    app = build_app(postgres_url)
    notice = _bearer(_event())

    async with _notices(postgres_url, app) as client:
        answers = [
            await client.post(_URL, headers=notice),
            await client.post(_URL, headers=notice),
            await client.post(_URL, headers={**notice, "Origin": "https://evil.example"}),
            # the scheme is case-insensitive, and the body is never read
            await client.post(
                _URL,
                headers={"Authorization": f"bEARER {_event()}"},
                content=b"x" * (2 * 1024 * 1024),
            ),
        ]

    assert [(a.status_code, a.content) for a in answers] == [(204, b"")] * 4


# builds the Authorization header of each refused notice; tokens are signed when the case runs
_REFUSED: dict[str, Callable[[], str | None]] = {
    "没有令牌": lambda: None,
    "Basic": lambda: f"Basic {_event()}",
    "Bearer 后为空": lambda: "Bearer ",
    "多个空格": lambda: f"Bearer   {_event()}",
    "非 ASCII": lambda: "Bearer é.é.é",
    "别的私钥": lambda: (
        f"Bearer {sign(_OTHER_KEY, 'admin', aud='blog-events', type='account.deleted')}"
    ),
    "受众 curryxu": lambda: f"Bearer {_event(aud='curryxu')}",
    "没有 type": lambda: f"Bearer {_event(type=...)}",
    "过期 31 秒": lambda: f"Bearer {_event(exp=int(time.time()) - 31)}",
    "访问令牌": lambda: f"Bearer {token()}",
}


@pytest.mark.parametrize("case", _REFUSED)
async def test_拒绝不合格的注销通知__不执行清理(postgres_url: str, case: str) -> None:
    app = build_app(postgres_url)
    cleaned: list[str] = []

    async def probe(_: AsyncSession, account_id: str) -> None:
        cleaned.append(account_id)

    app.state.account_cleanups.append(probe)

    async with _notices(postgres_url, app) as client:
        value = _REFUSED[case]()
        headers = {} if value is None else {b"Authorization": value.encode("latin-1")}
        response = await client.post(_URL, headers=headers)

    assert response.status_code == 401
    assert response.headers["content-type"].startswith("application/problem+json")
    assert response.json()["code"] == "unauthenticated"
    assert cleaned == []


async def test_拒绝不合格的注销通知__连续的未知密钥编号(postgres_url: str) -> None:
    app = build_app(postgres_url)
    fetches: list[httpx.Request] = []

    def publish(request: httpx.Request) -> httpx.Response:
        fetches.append(request)
        return httpx.Response(200, json=jwks(JWK))

    async with (
        _notices(postgres_url, app) as client,
        httpx.AsyncClient(transport=httpx.MockTransport(publish)) as keys,
    ):
        app.state.token_verifier.http = keys
        for kid in ("u1", "u2", "u3"):
            response = await client.post(_URL, headers=_bearer(_event(kid)))
            assert response.status_code == 401

    assert len(fetches) == 1


async def test_拒绝不合格的注销通知__公钥取不到(postgres_url: str) -> None:
    app = build_app(postgres_url)

    def fail(_: httpx.Request) -> httpx.Response:
        raise httpx.ConnectError("unreachable")

    async with (
        _notices(postgres_url, app) as client,
        httpx.AsyncClient(transport=httpx.MockTransport(fail)) as keys,
    ):
        app.state.token_verifier.http = keys
        response = await client.post(_URL, headers=_bearer(_event()))

    assert response.status_code == 503
    assert response.headers["content-type"].startswith("application/problem+json")
    assert response.json()["code"] == "auth_unavailable"


@pytest.mark.usefixtures("_drop_probe")
async def test_清理全部完成才确认送达__全部成功(
    postgres_url: str, db_session: AsyncSession
) -> None:
    app = build_app(postgres_url)

    async def first(session: AsyncSession, account_id: str) -> None:
        await _write(session, f"first {account_id}")

    async def second(session: AsyncSession, account_id: str) -> None:
        await _write(session, f"second {account_id}")

    app.state.account_cleanups.extend([first, second])

    async with _notices(postgres_url, app) as client:
        response = await client.post(_URL, headers=_bearer(_event()))

    assert response.status_code == 204
    rows = await db_session.execute(text("SELECT note FROM account_probe ORDER BY note"))
    assert list(rows.scalars()) == [f"first {_SUB}", f"second {_SUB}"]


@pytest.mark.usefixtures("_drop_probe")
async def test_清理全部完成才确认送达__一项失败(
    postgres_url: str, db_session: AsyncSession
) -> None:
    app = build_app(postgres_url)
    wrote: list[str] = []

    async def first(session: AsyncSession, account_id: str) -> None:
        await _write(session, account_id)
        wrote.append(account_id)

    async def second(_: AsyncSession, __: str) -> None:
        raise RuntimeError("cleanup failed")

    app.state.account_cleanups.extend([first, second])

    async with _notices(postgres_url, app) as client:
        response = await client.post(_URL, headers=_bearer(_event()))

    assert response.status_code == 500
    assert wrote == [_SUB]
    # the table itself was created in the undone transaction
    assert await db_session.scalar(text("SELECT to_regclass('account_probe')")) is None


def _assert_nothing_logged(caplog: pytest.LogCaptureFixture, notice: str) -> None:
    logged = caplog.text + "".join(str(vars(record)) for record in caplog.records)
    for secret in (_SUB, _JTI, notice, *notice.split(".")):
        assert secret not in logged
    assert [r.getMessage() for r in caplog.records if r.name.startswith("app.")] == []


async def _row_counts(session: AsyncSession) -> dict[str, int]:
    names = await session.execute(
        text("SELECT tablename FROM pg_tables WHERE schemaname = 'public'")
    )
    counts: dict[str, int] = {}
    for name in names.scalars().all():
        # names from the system catalog
        counts[name] = await session.scalar(text(f'SELECT count(*) FROM "{name}"')) or 0  # noqa: S608
    await session.rollback()
    return counts


async def test_处理通知不留账号信息__接受后数据库与日志(
    postgres_url: str, db_session: AsyncSession, caplog: pytest.LogCaptureFixture
) -> None:
    await make_post(db_session, "a", published_at=datetime(2026, 1, 1, tzinfo=UTC))
    before = await _row_counts(db_session)
    app = build_app(postgres_url, log_level="DEBUG")
    notice = _event()

    async with _notices(postgres_url, app) as client:
        response = await client.post(_URL, headers=_bearer(notice))

    assert response.status_code == 204
    _assert_nothing_logged(caplog, notice)
    # the marker that refuses the account's old tokens, and nothing else (post-reactions D37)
    assert await _row_counts(db_session) == {**before, "deleted_accounts": 1}


async def test_处理通知不留账号信息__拒绝后的日志(
    postgres_url: str, caplog: pytest.LogCaptureFixture
) -> None:
    app = build_app(postgres_url, log_level="DEBUG")
    notice = _event(exp=int(time.time()) - 31)

    async with _notices(postgres_url, app) as client:
        response = await client.post(_URL, headers=_bearer(notice))

    assert response.status_code == 401
    _assert_nothing_logged(caplog, notice)


async def _seed_content(session: AsyncSession) -> None:
    """The owner and a second writer (seed_others), and a writer with something of each kind."""
    await seed_others(session)
    await seed_writer(session)
    await make_post(session, "hello", published_at=AT, body="林一的正文", user_id=WRITER)
    session.add_all([working_copy(WRITER), image_row(WRITER), image_row(WRITER, deleted_at=AT)])
    await session.commit()
    await add_reviews(session, WRITER)


def _assert_seeded(rows: Rows) -> None:
    """So that nothing being changed cannot mean there was nothing to change."""
    assert all(rows_of(rows, None)[name] for name in SITE_OWNED)


async def _notify(client: httpx.AsyncClient, account_id: str) -> int:
    response = await client.post(_URL, headers=_bearer(_event(sub=account_id)))
    return response.status_code


async def test_账号注销后处理作者内容__直接注销(
    postgres_url: str, db_session: AsyncSession
) -> None:
    await _seed_content(db_session)
    app = build_app(postgres_url, author_profiles_enabled=True)
    public = ["/api/v1/posts/hello", "/api/v1/authors/linyi"]

    async with _notices(postgres_url, app) as client, same_app_client(app, sub=None) as reader:
        assert [(await reader.get(path)).status_code for path in public] == [200, 200]

        assert await _notify(client, WRITER) == 204
        first = await stored_rows(db_session)
        assert await _notify(client, WRITER) == 204

        assert [(await reader.get(path)).status_code for path in public] == [404, 404]
    rows = await stored_rows(db_session)
    assert rows == first
    assert take_deletion_markers(rows) == [WRITER]
    stored = repr(rows)
    for secret in (WRITER, PEN_NAME, "林一"):
        assert secret not in stored
    assert [row["user_id"] for row in rows["authors"]] == [WRITER_B]


async def test_退出后只保留主页地址__没公开过的账号注销(
    postgres_url: str, db_session: AsyncSession
) -> None:
    await seed_writer(db_session)
    db_session.add(working_copy(WRITER))
    await db_session.commit()
    await add_reviews(db_session, WRITER)  # sent in, and never approved

    async with _notices(postgres_url, build_app(postgres_url)) as client:
        assert await _notify(client, WRITER) == 204

    await assert_address_free(db_session, "linyi")


@pytest.mark.parametrize("status", ["published", "unpublished"])
async def test_退出后只保留主页地址__公开过的账号注销(
    postgres_url: str, db_session: AsyncSession, status: str
) -> None:
    await seed_writer(db_session)
    await make_post(db_session, "mine", status=status, published_at=AT, user_id=WRITER)

    async with _notices(postgres_url, build_app(postgres_url)) as client:
        assert await _notify(client, WRITER) == 204

    rows = await stored_rows(db_session)
    assert [row["handle"] for row in rows["retired_handles"]] == ["linyi"]
    assert rows["author_profiles"] == []


@pytest.mark.parametrize("swapped", [False, True], ids=["登记次序", "次序调换"])
@pytest.mark.parametrize("left", [False, True], ids=["没退出", "已退出"])
async def test_开始写作与注销同时发生__停写记录随注销删除(
    postgres_url: str, db_session: AsyncSession, left: bool, swapped: bool
) -> None:
    await _seed_content(db_session)
    await add_writer(db_session, STRANGER)
    times = {
        user_id: AT + timedelta(seconds=n) for n, user_id in enumerate((WRITER, WRITER_B, STRANGER))
    }
    db_session.add_all(WritingStop(user_id=who, stopped_at=at) for who, at in times.items())
    await db_session.commit()
    app = build_app(postgres_url)
    if left:
        await service.leave(db_session, WRITER, keep_published=False)
        kept = (await stored_rows(db_session))["writing_stops"]
        assert {row["user_id"] for row in kept} == set(times)
    if swapped:
        app.state.account_cleanups.reverse()

    async with _notices(postgres_url, app) as client:
        for _ in range(2):  # the notice may come again
            assert await _notify(client, WRITER) == 204

    rows = await stored_rows(db_session)
    assert take_deletion_markers(rows) == [WRITER]
    assert WRITER not in repr(rows)
    # nobody else's
    assert {row["user_id"]: row["stopped_at"] for row in rows["writing_stops"]} == {
        who: at for who, at in times.items() if who != WRITER
    }


def test_账号注销后处理作者内容__恰有读者与作者两个清理(postgres_url: str) -> None:
    cleanups = build_app(postgres_url).state.account_cleanups

    author = service.account_cleanup(AUTHOR)
    assert len(cleanups) == 2
    assert cleanups[0] is erase_deleted_account
    assert cleanups[1].__code__ is author.__code__


@pytest.mark.parametrize("state", ["等待", "被退回"])
async def test_退出与注销时删除没通过的资料__被退回后注销(
    postgres_url: str, db_session: AsyncSession, state: str
) -> None:
    await _seed_content(db_session)
    app = build_app(postgres_url, open_writing=True)
    name, bio, reason = "林二笔名", "还没通过的简介", "不能冒充别人"
    reviews = "/api/v1/admin/profile-reviews"
    profile = "/api/v1/admin/profile"

    async with (
        _notices(postgres_url, app) as client,
        same_app_client(app, sub=WRITER) as writer,
        same_app_client(app, sub=WRITER_B) as other,
        same_app_client(app, sub=AUTHOR) as owner,
    ):
        saved = await writer.put(profile, json={"name": name, "bio": bio})
        assert saved.status_code == 200, saved.text
        (item,) = (await owner.get(reviews)).json()["items"]
        read = {"profileId": item["profileId"], "seen": item["seen"]}
        if state == "被退回":
            body = read | {"reason": reason}
            assert (await owner.post(f"{reviews}/return", json=body)).status_code == 204

        assert await _notify(client, WRITER) == 204
        approved = await owner.post(f"{reviews}/approve", json=read)
        stored = repr(await stored_rows(db_session))
        free = await other.put(profile, json={"name": name, "bio": ""})

    assert (approved.status_code, approved.json()["code"]) == (409, "review_gone")
    for secret in (name, bio, reason):
        assert secret not in stored
    assert free.status_code == 200, free.text


async def test_账号注销后处理作者内容__提交后不再按账号编号计次(
    postgres_url: str, db_session: AsyncSession, monkeypatch: pytest.MonkeyPatch
) -> None:
    await _seed_content(db_session)
    app = build_app(postgres_url)
    counted = app.state.export_counts._counters
    app.state.export_counts.take(WRITER, datetime.now(UTC))
    app.state.export_counts.take(WRITER_B, datetime.now(UTC))

    async def _fail(_: AsyncSession, __: str) -> None:
        raise RuntimeError("database gone")

    async with _notices(postgres_url, app) as client:
        with monkeypatch.context() as broken:
            broken.setattr(repositories, "delete_member", _fail)
            assert await _notify(client, WRITER) == 500
        assert list(counted) == [WRITER, WRITER_B]

        assert await _notify(client, WRITER) == 204

    assert list(counted) == [WRITER_B]


async def test_账号注销后处理作者内容__处理失败(
    postgres_url: str, db_session: AsyncSession, monkeypatch: pytest.MonkeyPatch
) -> None:
    await _seed_content(db_session)
    before = await stored_rows(db_session)
    app = build_app(postgres_url)
    real = repositories.delete_member

    async def _fail(session: AsyncSession, user_id: str) -> None:
        await real(session, user_id)  # the last statement ran, and nothing is committed
        raise RuntimeError("database gone")

    async with _notices(postgres_url, app) as client:
        with monkeypatch.context() as broken:
            broken.setattr(repositories, "delete_member", _fail)
            assert await _notify(client, WRITER) == 500
        assert await stored_rows(db_session) == before

        assert await _notify(client, WRITER) == 204

    rows = await stored_rows(db_session)
    assert take_deletion_markers(rows) == [WRITER]
    assert WRITER not in repr(rows)


async def test_账号注销后处理作者内容__保留匿名的文章不受影响(
    postgres_url: str, db_session: AsyncSession
) -> None:
    await _seed_content(db_session)
    await make_post(db_session, "kept", published_at=AT, body="留下的正文", user_id="departed")
    db_session.add_all([working_copy("departed"), image_row("departed")])
    await db_session.commit()
    before = rows_of(await stored_rows(db_session), "departed")
    assert all(before[name] for name in ("posts", "post_working_copies", "media"))
    app = build_app(postgres_url)

    async with _notices(postgres_url, app) as client, same_app_client(app, sub=None) as reader:
        assert await _notify(client, WRITER) == 204
        assert (await reader.get("/api/v1/posts/kept")).status_code == 200

    assert rows_of(await stored_rows(db_session), "departed") == before


async def test_账号注销后处理作者内容__不在作者名单上的账号(
    postgres_url: str, db_session: AsyncSession
) -> None:
    await seed_others(db_session)
    await make_profile(db_session, "former", PEN_NAME, user_id=STRANGER, bio=BIO)
    await make_post(db_session, "former-live", published_at=AT, user_id=STRANGER)
    db_session.add_all([working_copy(STRANGER), image_row(STRANGER)])
    await db_session.commit()
    await add_reviews(db_session, STRANGER)
    before = await stored_rows(db_session)
    _assert_seeded(before)
    seeded = rows_of(before, STRANGER)
    assert all(seeded[name] for name in OWNED - {"authors"})
    assert not seeded["authors"]

    async with _notices(postgres_url, build_app(postgres_url)) as client:
        assert await _notify(client, STRANGER) == 204

    after = await stored_rows(db_session)
    assert not any(rows_of(after, STRANGER).values())
    owner = rows_of(before, None)
    assert rows_of(after, None) == owner
    assert view_counts_of(after, owner["posts"]) == view_counts_of(before, owner["posts"])


@pytest.mark.parametrize("account_id", [WRITER, WRITER_B, STRANGER])
async def test_站长的内容不受退出与注销影响__别人注销(
    postgres_url: str, db_session: AsyncSession, account_id: str
) -> None:
    await _seed_content(db_session)
    before = await stored_rows(db_session)
    _assert_seeded(before)

    async with _notices(postgres_url, build_app(postgres_url)) as client:
        assert await _notify(client, account_id) == 204

    after = await stored_rows(db_session)
    owner = rows_of(before, None)
    assert rows_of(after, None) == owner
    counts = view_counts_of(before, owner["posts"])
    assert counts and view_counts_of(after, owner["posts"]) == counts
    assert {row["version"] for row in owner["post_working_copies"]} == {2}


async def test_站长的内容不受退出与注销影响__站长账号的通知(
    postgres_url: str, db_session: AsyncSession
) -> None:
    await _seed_content(db_session)
    # written under the owner's own id, as by an invited writer later configured as the owner:
    # nothing at all is to be deleted for that account
    await make_post(db_session, "mine", published_at=AT, user_id=AUTHOR)
    db_session.add_all([working_copy(AUTHOR), image_row(AUTHOR)])
    await add_writer(db_session, AUTHOR)
    before = await stored_rows(db_session)
    _assert_seeded(before)

    async with _notices(postgres_url, build_app(postgres_url)) as client:
        assert await _notify(client, AUTHOR) == 204

    after = await stored_rows(db_session)
    # the account is marked as deleted, as any reader's; no content row changes
    assert (take_deletion_markers(before), take_deletion_markers(after)) == ([], [AUTHOR])
    assert after == before


async def test_站长的内容不受退出与注销影响__没有配置站长(
    postgres_url: str, db_session: AsyncSession
) -> None:
    await _seed_content(db_session)
    before = await stored_rows(db_session)
    _assert_seeded(before)

    async with _notices(postgres_url, build_app(postgres_url, author=None)) as client:
        assert await _notify(client, WRITER) == 204

    after = await stored_rows(db_session)
    assert rows_of(after, None) == rows_of(before, None)
    assert take_deletion_markers(after) == [WRITER]
    assert WRITER not in repr(after)  # the notice was handled, not ignored


async def _assert_refused(session: AsyncSession, owner_id: str | None, account_id: str) -> None:
    """The handler is called directly: the endpoint answers 401 to an empty id."""
    await _seed_content(session)
    session.add_all([working_copy("removed"), image_row("departed")])
    await session.commit()
    before = await stored_rows(session)
    _assert_seeded(before)

    await service.account_cleanup(owner_id)(session, account_id)
    await session.commit()

    assert await stored_rows(session) == before


@pytest.mark.parametrize("owner_id", [AUTHOR, None])
async def test_站长的内容不受退出与注销影响__账号编号为空(
    db_session: AsyncSession, owner_id: str | None
) -> None:
    await _assert_refused(db_session, owner_id, "")


@pytest.mark.parametrize("marker", ["removed", "departed"])
async def test_站长的内容不受退出与注销影响__账号编号是标记值(
    db_session: AsyncSession, marker: str
) -> None:
    await _assert_refused(db_session, AUTHOR, marker)

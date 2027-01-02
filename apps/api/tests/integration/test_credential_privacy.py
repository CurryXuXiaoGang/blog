"""Only the authoring API and the readers' own read the login cookie. Tokens are kept nowhere, and
account ids only as data about readers, as the ownership and list of writers, in the record of a
stop, and in the markers of deleted accounts."""

from __future__ import annotations

import logging
import re
import time
import uuid
from collections.abc import Generator
from datetime import UTC, datetime

import httpx
import pytest
from sqlalchemy import Text, literal_column, select, table, text
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.ext.asyncio import AsyncSession

from app.content.interactions.models import PostFavorite, PostLike
from app.content.models import PostStatus
from app.core.readers.models import DeletedAccount
from app.core.writers import GUIDELINES_VERSION, stop_writing
from tests.auth_keys import jwks
from tests.integration.admin_client import (
    AUTHOR,
    JWK,
    SITE,
    STRANGER,
    WRITER,
    add_writer,
    admin_client,
    build_app,
    publish_as_owner_approved,
    seen_of,
    token,
)
from tests.integration.posts_factory import make_post, make_profile
from tests.integration.reader_client import OTHER_READER, PROBE, READER, probe_app, reader_token
from tests.service_logs import served, traces_of

_POSTS = "/api/v1/admin/posts"
_PUBLIC = "/api/v1/posts"
_REACTIONS = "/api/v1/me/reactions"
_CANCEL = "/api/v1/me/offline-reactions/cancel"
_LIKED = {"slug": "hello", "kind": "like", "on": True}
_KEPT = {"slug": "hello", "kind": "favorite", "on": True}
_EXPORT = "/api/v1/me/export"
_ADMIN = "/api/v1/admin"
_START = "/api/v1/me/writing"


@pytest.fixture
def _restore_log_level() -> Generator[None]:
    level = logging.getLogger().level
    yield
    logging.getLogger().setLevel(level)


async def test_只在需要身份的接口读取登录Cookie__公开接口不读它(
    postgres_url: str, db_session: AsyncSession
) -> None:
    await make_post(
        db_session,
        "hello",
        published_at=datetime(2026, 1, 1, tzinfo=UTC),
        title="标题",
        body="正文",
    )
    fetched: list[str] = []

    def serve_keys(request: httpx.Request) -> httpx.Response:
        fetched.append(str(request.url))
        return httpx.Response(200, json=jwks(JWK))

    app = build_app(postgres_url, reactions_enabled=True)
    cookie = {"Cookie": f"cx_access={token()}"}
    async with (
        admin_client(postgres_url, app=app, cookie=None, origin=None) as client,
        httpx.AsyncClient(transport=httpx.MockTransport(serve_keys)) as keys,
    ):
        app.state.token_verifier.http = keys
        for path, status in (
            (_PUBLIC, 200),
            (f"{_PUBLIC}/hello", 200),
            (f"{_PUBLIC}/none", 404),
            (f"{_PUBLIC}/hello/likes", 200),
        ):
            anonymous = await client.get(path)
            signed_in = await client.get(path, headers=cookie)

            assert anonymous.status_code == signed_in.status_code == status
            assert anonymous.content == signed_in.content
            assert anonymous.headers == signed_in.headers
        assert fetched == []

        # the counter is wired: the same cookie on the authoring API does fetch the keys
        assert (await client.get(_POSTS, headers=cookie)).status_code == 200
        assert len(fetched) == 1


@pytest.mark.parametrize(
    "arbitrary",
    # the second names a key id, so reading it would mean asking the login service
    ["not-a-token", "eyJhbGciOiJSUzI1NiIsImtpZCI6Im5vbmUifQ.e30.c2ln"],
    ids=["乱码", "带kid的伪令牌"],
)
async def test_登录服务不可达时照常阅读__公开接口(
    postgres_url: str, db_session: AsyncSession, arbitrary: str
) -> None:
    await make_post(
        db_session,
        "hello",
        published_at=datetime(2026, 1, 1, tzinfo=UTC),
        title="标题",
        body="正文",
    )
    requested: list[str] = []

    def down(request: httpx.Request) -> httpx.Response:
        requested.append(str(request.url))
        raise httpx.ConnectTimeout("timed out")

    app = build_app(postgres_url)
    async with (
        admin_client(postgres_url, app=app, cookie=arbitrary, origin=None) as client,
        httpx.AsyncClient(transport=httpx.MockTransport(down)) as keys,
    ):
        app.state.token_verifier.http = keys
        listed = await client.get(_PUBLIC)
        detail = await client.get(f"{_PUBLIC}/hello")

    assert (listed.status_code, detail.status_code) == (200, 200)
    assert [item["slug"] for item in listed.json()["items"]] == ["hello"]
    assert detail.json()["title"] == "标题"
    assert requested == []


async def _everything_stored(session: AsyncSession) -> str:
    """Every row of every table as text."""
    names = await session.execute(
        text("SELECT tablename FROM pg_tables WHERE schemaname = 'public'")
    )
    rows: list[str] = []
    for name in names.scalars().all():
        # t::text is the whole row, so every column is searched; table() quotes the name
        statement = select(literal_column("t::text", Text)).select_from(table(name).alias("t"))
        rows.extend((await session.execute(statement)).scalars().all())
    return "\n".join(rows)


_OWNERSHIP = {
    "authors.user_id",
    "posts.user_id",
    "post_working_copies.user_id",
    # approval needs the writer's profile (add-profile-review)
    "author_profiles.user_id",
}


async def _columns_holding(session: AsyncSession, account_id: str, used: str) -> set[str]:
    """Every column of every table that holds the account id; the token is in none."""
    names = await session.execute(
        text("SELECT tablename FROM pg_tables WHERE schemaname = 'public'")
    )
    holding: set[str] = set()
    for name in names.scalars().all():
        statement = select(literal_column("to_jsonb(t)", JSONB)).select_from(table(name).alias("t"))
        for row in (await session.execute(statement)).scalars().all():
            holding |= {f"{name}.{key}" for key, value in row.items() if account_id in str(value)}
            assert used not in str(row)
    return holding


@pytest.mark.usefixtures("_restore_log_level")
async def test_各种结果下的日志与数据库(
    postgres_url: str, db_session: AsyncSession, capsys: pytest.CaptureFixture[str]
) -> None:
    good = token()
    expired = token(exp=int(time.time()) - 60)
    without_mfa = token(mfa=False)
    stranger = token(sub=STRANGER)
    unverifiable = token(iat=int(time.time()) - 1)
    post_id = str(uuid.uuid4())
    content = {"slug": "hello", "title": "标题", "summary": "摘要", "bodyMarkdown": "正文"}
    responses: list[httpx.Response] = []

    def as_(used: str) -> dict[str, str]:
        return {"Cookie": f"cx_access={used}"}

    def down(_: httpx.Request) -> httpx.Response:
        raise httpx.ConnectTimeout("timed out")

    # a separate app, so that no public key has been fetched yet
    app = build_app(postgres_url, log_level="DEBUG")
    async with (
        admin_client(postgres_url, app=app, cookie=None) as client,
        httpx.AsyncClient(transport=httpx.MockTransport(down)) as keys,
    ):
        app.state.token_verifier.http = keys
        responses.append(await client.get(_POSTS, headers=as_(unverifiable)))

    app = build_app(postgres_url, log_level="DEBUG")
    async with admin_client(postgres_url, app=app, cookie=None) as client:
        assert logging.getLogger().level == logging.DEBUG
        for used in (expired, without_mfa, stranger):
            responses.append(await client.get(_POSTS, headers=as_(used)))
        client.headers.update(as_(good))
        responses.append(await client.post(_POSTS, json={"id": "not-a-uuid"}))
        created = await client.post(_POSTS, json={"id": post_id, **content})
        responses.append(
            await client.put(
                f"{_POSTS}/{post_id}", json={**content, "title": "过时的改动", "version": 99}
            )
        )
        responses.append(await client.post(f"{_POSTS}/{post_id}/publish", json={"version": 1}))

    assert created.status_code == 201, created.text
    assert [r.status_code for r in responses] == [503, 401, 403, 403, 400, 409, 200]
    assert [r.json()["code"] for r in responses[2:4]] == ["mfa_required", "not_author"]

    captured = capsys.readouterr()
    logged = captured.out + captured.err
    stored = await _everything_stored(db_session)
    # both searches look at the real thing: the refusals are logged and the post is stored
    assert "authentication failed: unauthenticated" in logged
    assert "authentication failed: auth_unavailable" in logged
    assert post_id in stored

    secrets = [AUTHOR, STRANGER]
    for used in (good, expired, without_mfa, stranger, unverifiable):
        # payload and signature on their own too: a token cut apart is still a token
        secrets += [used, *used.split(".")[1:]]
    for secret in secrets:
        assert secret not in logged
        assert secret not in stored
        assert all(secret not in r.text for r in [*responses, created])


@pytest.mark.usefixtures("_restore_log_level")
async def test_读者操作的日志__无账号编号(
    postgres_url: str, db_session: AsyncSession, capsys: pytest.CaptureFixture[str]
) -> None:
    good = reader_token(nickname="甲", nickname_rev=1)
    expired = reader_token(exp=int(time.time()) - 60)
    app = probe_app(postgres_url, log_level="DEBUG")
    serve_keys = httpx.MockTransport(lambda _: httpx.Response(200, json=jwks(JWK)))
    # a real server, so that its access log is searched too
    async with served(app) as client, httpx.AsyncClient(transport=serve_keys) as keys:
        # once this is answered the app has started, and has the verifier whose keys are replaced
        assert (await client.get("/healthz")).status_code == 200
        app.state.token_verifier.http = keys
        client.headers.update({"Cookie": f"cx_access={good}", "Origin": SITE})
        responses = [
            await client.put(PROBE),  # makes the row
            await client.get(PROBE),  # reads it
            await client.put(PROBE),
            await client.delete(PROBE),
            await client.put(PROBE, headers={"Origin": "https://curryxu.com"}),
            await client.get(PROBE, headers={"Cookie": f"cx_access={expired}"}),
            await client.post(PROBE, json={}),
            await client.get(f"{PROBE}/boom"),
        ]
        db_session.add(DeletedAccount(user_id=READER))
        await db_session.commit()
        responses.append(await client.put(PROBE))

    assert [r.status_code for r in responses] == [204, 200, 204, 204, 403, 401, 400, 500, 401]
    captured = capsys.readouterr()
    logged = captured.out + captured.err
    stored = await _everything_stored(db_session)
    # both searches look at the real thing
    assert "authentication failed: unauthenticated" in logged
    assert "unhandled error" in logged
    assert READER in stored and "甲" in stored

    for used in (good, expired):
        for secret in (used, *used.split(".")[1:]):
            assert secret not in logged
            assert secret not in stored
            assert all(secret not in r.text for r in responses)
    assert READER not in logged
    assert all(READER not in r.text for r in responses)


@pytest.mark.usefixtures("_restore_log_level")
async def test_读者操作的日志__点赞收藏与导出直到被限流(
    postgres_url: str, db_session: AsyncSession, capsys: pytest.CaptureFixture[str]
) -> None:
    now = datetime(2026, 1, 1, tzinfo=UTC)
    await make_post(db_session, "hello", published_at=now, title="标题", body="正文")
    liker, exporter = reader_token(), reader_token(OTHER_READER)
    app = build_app(postgres_url, reactions_enabled=True, log_level="DEBUG")
    # held still, so that no rate window closes during the test
    app.state.clock = lambda: now
    serve_keys = httpx.MockTransport(lambda _: httpx.Response(200, json=jwks(JWK)))
    # a real server, so that its access log is searched too
    async with served(app) as client, httpx.AsyncClient(transport=serve_keys) as keys:
        # once this is answered the app has started, and has the verifier whose keys are replaced
        assert (await client.get("/healthz")).status_code == 200
        app.state.token_verifier.http = keys
        assert logging.getLogger().level == logging.DEBUG
        client.headers.update({"Cookie": f"cx_access={liker}", "Origin": SITE})
        reactions = [await client.post(_REACTIONS, json=(_LIKED, _KEPT)[n % 2]) for n in range(32)]
        client.headers.update({"Cookie": f"cx_access={exporter}"})
        exports = [await client.get(_EXPORT) for _ in range(6)]

    # both buttons share the limit
    assert [r.status_code for r in reactions] == [200] * 30 + [429] * 2
    assert [r.status_code for r in exports] == [200] * 5 + [429]
    captured = capsys.readouterr()
    logged = captured.out + captured.err
    # the search looks at the real thing: every request is in the access log, the refused ones too
    for path in (_REACTIONS, _EXPORT):
        assert path in logged
    assert "429" in logged
    # and the account did act
    assert READER in await _everything_stored(db_session)

    for account, used in ((READER, liker), (OTHER_READER, exporter)):
        for secret in (account, used, *used.split(".")[1:]):
            assert secret not in logged
            assert all(secret not in r.text for r in [*reactions, *exports])


@pytest.mark.usefixtures("_restore_log_level")
async def test_读者操作的日志__点赞收藏的网址固定且不含文章(
    postgres_url: str, db_session: AsyncSession, capsys: pytest.CaptureFixture[str]
) -> None:
    now = datetime(2026, 1, 1, tzinfo=UTC)
    marked = datetime(2026, 1, 2, 3, 4, 5, 123456, tzinfo=UTC)
    slug, gone_slug = "qzv-marker-slug", "qzw-marker-gone"
    post = await make_post(db_session, slug, published_at=now)
    gone = await make_post(db_session, gone_slug, status=PostStatus.UNPUBLISHED, published_at=now)
    db_session.add_all(
        kind(post_id=gone.id, user_id=READER, created_at=marked)
        for kind in (PostLike, PostFavorite)
    )
    await db_session.commit()
    app = build_app(postgres_url, reactions_enabled=True, log_level="DEBUG")
    app.state.clock = lambda: now
    serve_keys = httpx.MockTransport(lambda _: httpx.Response(200, json=jwks(JWK)))
    reactions = [
        {"slug": slug, "kind": kind, "on": on}
        for kind in ("like", "favorite")
        for on in (True, False)
    ]
    cancels = [{"kind": kind, "reactedAt": marked.isoformat()} for kind in ("like", "favorite")]
    wrong: list[tuple[str, dict[str, object]]] = [
        (_REACTIONS, {**reactions[0], "on": "true"}),
        (_REACTIONS, {**reactions[0], slug: slug}),
        (_REACTIONS, {**reactions[0], "slug": gone_slug}),
        (_CANCEL, {**cancels[0], "slug": slug}),
        (_CANCEL, {"kind": slug, "reactedAt": f"{marked.isoformat()}?"}),
    ]
    # no page is read and no state asked for: those addresses do name the post
    async with served(app) as client, httpx.AsyncClient(transport=serve_keys) as keys:
        assert (await client.get("/healthz")).status_code == 200
        app.state.token_verifier.http = keys
        assert logging.getLogger().level == logging.DEBUG
        client.headers.update({"Cookie": f"cx_access={reader_token()}", "Origin": SITE})
        calls = [(_REACTIONS, body) for body in reactions] + [(_CANCEL, body) for body in cancels]
        done = [await client.post(url, json=body) for url, body in calls]
        refused = [await client.post(url, json=body) for url, body in wrong]
        while not app.state.reaction_minute_rate.take(READER, now):
            pass
        limited = [await client.post(url, json=body) for url, body in calls]

    assert [r.status_code for r in done] == [200] * 4 + [204] * 2
    assert [r.status_code for r in refused] == [400, 400, 404, 400, 400]
    assert [r.status_code for r in limited] == [429] * 6
    captured = capsys.readouterr()
    logged = captured.out + captured.err
    # every one of them is in the access log, under one of the two addresses and nothing more
    asked = re.findall(r"(POST \S+) HTTP/", logged)
    assert len(asked) == len([*done, *refused, *limited])
    assert set(asked) == {f"POST {_REACTIONS}", f"POST {_CANCEL}"}
    for secret in (slug, gone_slug, marked.isoformat(), str(marked), "03:04:05.123456"):
        assert traces_of(secret, logged) == []
    for secret in (str(post.id), post.id.hex, str(gone.id), gone.id.hex, READER):
        assert secret not in logged


@pytest.mark.usefixtures("_restore_log_level")
async def test_受邀作者的编号只在归属与名单里(
    postgres_url: str, db_session: AsyncSession, capsys: pytest.CaptureFixture[str]
) -> None:
    await add_writer(db_session, WRITER)
    await make_profile(db_session, "jia", "甲", user_id=WRITER)
    used = token(sub=WRITER)
    post_id = str(uuid.uuid4())
    content = {"slug": "theirs", "title": "标题", "summary": "摘要", "bodyMarkdown": "正文"}

    app = build_app(postgres_url, open_writing=True, log_level="DEBUG")
    async with admin_client(postgres_url, app=app, cookie=used) as client:
        created = await client.post(_POSTS, json={"id": post_id, **content})
        refused = await client.post(f"{_POSTS}/{post_id}/publish", json={"version": 1})
        await publish_as_owner_approved(app, client, post_id)
        published = await client.get(f"{_POSTS}/{post_id}")
        public = await client.get(f"{_PUBLIC}/theirs")

    responses = (created, refused, published, public)
    assert [r.status_code for r in responses] == [201, 403, 200, 200]
    captured = capsys.readouterr()
    logged = captured.out + captured.err
    for secret in (WRITER, used, *used.split(".")[1:]):
        assert secret not in logged
        assert all(secret not in r.text for r in responses)

    assert await _columns_holding(db_session, WRITER, used) == _OWNERSHIP


async def test_受邀作者的编号只在归属与名单里__也点赞收藏时另在读者数据里(
    postgres_url: str, db_session: AsyncSession
) -> None:
    await add_writer(db_session, WRITER)
    await make_profile(db_session, "jia", "甲", user_id=WRITER)
    used = token(sub=WRITER)
    post_id = str(uuid.uuid4())
    content = {"slug": "hello", "title": "标题", "summary": "摘要", "bodyMarkdown": "正文"}

    app = build_app(postgres_url, open_writing=True, reactions_enabled=True)
    async with admin_client(postgres_url, app=app, cookie=used) as client:
        created = await client.post(_POSTS, json={"id": post_id, **content})
        await publish_as_owner_approved(app, client, post_id)
        reactions = [await client.post(_REACTIONS, json=body) for body in (_LIKED, _KEPT)]
        responses = [created, *reactions]

    assert [r.status_code for r in responses] == [201, 200, 200]
    assert await _columns_holding(db_session, WRITER, used) == _OWNERSHIP | {
        "readers.user_id",
        "post_likes.user_id",
        "post_favorites.user_id",
    }


async def test_受邀作者的编号只在归属与名单里__关注时另在关注记录里(
    postgres_url: str, db_session: AsyncSession
) -> None:
    await add_writer(db_session, WRITER)
    await make_profile(db_session, "curry", "站长", user_id=None)
    await make_post(db_session, "owners", published_at=datetime(2026, 1, 1, tzinfo=UTC))
    used = token(sub=WRITER)

    app = build_app(postgres_url, author_profiles_enabled=True, author_follows_enabled=True)
    async with admin_client(postgres_url, app=app, cookie=used) as client:
        followed = await client.put(
            "/api/v1/me/follows", json={"handle": "curry", "following": True}
        )

    assert followed.status_code == 200, followed.text
    assert await _columns_holding(db_session, WRITER, used) == {
        "authors.user_id",
        "readers.user_id",
        "author_follows.user_id",
    }


@pytest.mark.usefixtures("_restore_log_level")
async def test_受邀作者的编号只在归属与名单里__从开始写作到停写后退出(
    postgres_url: str, db_session: AsyncSession, capsys: pytest.CaptureFixture[str]
) -> None:
    used, owners = token(sub=WRITER, mfa=False), token()
    as_owner = {"Cookie": f"cx_access={owners}"}
    post = f"{_POSTS}/{(post_id := str(uuid.uuid4()))}"
    form = {"name": "林一", "handle": "linyi", "bio": "", "guidelinesVersion": GUIDELINES_VERSION}
    content = {"slug": "theirs", "title": "标题", "summary": "摘要", "bodyMarkdown": "正文"}
    held: dict[str, set[str]] = {}

    app = build_app(postgres_url, open_writing=True, log_level="DEBUG")
    serve_keys = httpx.MockTransport(lambda _: httpx.Response(200, json=jwks(JWK)))
    # a real server, so that its access log is searched too
    async with served(app) as client, httpx.AsyncClient(transport=serve_keys) as keys:
        # once this is answered the app has started, and has the verifier whose keys are replaced
        assert (await client.get("/healthz")).status_code == 200
        app.state.token_verifier.http = keys
        client.headers.update({"Cookie": f"cx_access={used}", "Origin": SITE})
        responses = [
            await client.post(_START, json={**form, "agreed": True}),
            await client.post(_POSTS, json={"id": post_id, **content}),
            await client.post(f"{post}/submit", json={"version": 1}),
        ]
        held["提交"] = await _columns_holding(db_session, WRITER, used)
        listed = await client.get(f"{_ADMIN}/reviews", headers=as_owner)
        review = f"{_ADMIN}/reviews/{listed.json()['items'][0]['submissionId']}"
        responses += [
            listed,
            await client.post(
                f"{review}/approve",
                headers=as_owner,
                json={"profileSeen": seen_of("linyi", "林一", "")},
            ),
            await client.get(f"{_PUBLIC}/theirs"),
        ]
        async with app.state.session_factory() as session:
            assert await stop_writing(session, WRITER, datetime.now(UTC))
            await session.commit()
        held["停写"] = await _columns_holding(db_session, WRITER, used)
        leave = {"keepPublished": True, "confirm": True}
        responses += [
            await client.get(_POSTS),
            await client.get(f"{_ADMIN}/my-data"),
            await client.post(f"{_ADMIN}/my-data/leave", json=leave),
            await client.post(_START, json={**form, "agreed": True}),
        ]
        held["退出"] = await _columns_holding(db_session, WRITER, used)

    statuses = [r.status_code for r in responses]
    assert statuses == [201, 201, 200, 200, 200, 200, 403, 200, 204, 403]
    started = _OWNERSHIP | {"author_profiles.user_id"}
    assert held == {
        "提交": started - {"posts.user_id"} | {"post_reviews.user_id"},
        "停写": started | {"writing_stops.user_id"},
        "退出": {"writing_stops.user_id"},
    }
    captured = capsys.readouterr()
    logged = captured.out + captured.err
    # the search looks at the real thing: every request is in the access log
    for path in (_START, f"{_POSTS}/{post_id}/submit", f"{_ADMIN}/my-data/leave"):
        assert path in logged
    for secret in (
        WRITER,
        AUTHOR,
        *(part for t in (used, owners) for part in (t, *t.split(".")[1:])),
    ):
        assert secret not in logged
        assert all(secret not in r.text for r in responses)

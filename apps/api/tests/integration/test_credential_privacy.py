"""The login cookie is read by the authoring API only; tokens and account ids are kept nowhere."""

from __future__ import annotations

import logging
import time
import uuid
from collections.abc import Generator
from datetime import UTC, datetime

import httpx
import pytest
from sqlalchemy import Text, literal_column, select, table, text
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.ext.asyncio import AsyncSession

from tests.auth_keys import jwks
from tests.integration.admin_client import (
    AUTHOR,
    JWK,
    STRANGER,
    WRITER,
    add_writer,
    admin_client,
    build_app,
    token,
)
from tests.integration.posts_factory import make_post

_POSTS = "/api/v1/admin/posts"
_PUBLIC = "/api/v1/posts"


@pytest.fixture
def _restore_log_level() -> Generator[None]:
    level = logging.getLogger().level
    yield
    logging.getLogger().setLevel(level)


async def test_只在写作接口读取登录Cookie__公开接口不读它(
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

    app = build_app(postgres_url)
    cookie = {"Cookie": f"cx_access={token()}"}
    async with (
        admin_client(postgres_url, app=app, cookie=None, origin=None) as client,
        httpx.AsyncClient(transport=httpx.MockTransport(serve_keys)) as keys,
    ):
        app.state.token_verifier.http = keys
        for path, status in ((_PUBLIC, 200), (f"{_PUBLIC}/hello", 200), (f"{_PUBLIC}/none", 404)):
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
async def test_受邀作者的编号只在归属与名单里(
    postgres_url: str, db_session: AsyncSession, capsys: pytest.CaptureFixture[str]
) -> None:
    await add_writer(db_session, WRITER)
    used = token(sub=WRITER)
    post_id = str(uuid.uuid4())
    content = {"slug": "theirs", "title": "标题", "summary": "摘要", "bodyMarkdown": "正文"}

    app = build_app(postgres_url, log_level="DEBUG")
    async with admin_client(postgres_url, app=app, cookie=used) as client:
        created = await client.post(_POSTS, json={"id": post_id, **content})
        published = await client.post(f"{_POSTS}/{post_id}/publish", json={"version": 1})
        public = await client.get(f"{_PUBLIC}/theirs")

    assert [created.status_code, published.status_code, public.status_code] == [201, 200, 200]
    captured = capsys.readouterr()
    logged = captured.out + captured.err
    for secret in (WRITER, used, *used.split(".")[1:]):
        assert secret not in logged
        assert all(secret not in r.text for r in (created, published, public))

    names = await db_session.execute(
        text("SELECT tablename FROM pg_tables WHERE schemaname = 'public'")
    )
    holding: set[str] = set()
    for name in names.scalars().all():
        statement = select(literal_column("to_jsonb(t)", JSONB)).select_from(table(name).alias("t"))
        for row in (await db_session.execute(statement)).scalars().all():
            holding |= {f"{name}.{key}" for key, value in row.items() if WRITER in str(value)}
            assert used not in str(row)
    assert holding == {"authors.user_id", "posts.user_id", "post_working_copies.user_id"}

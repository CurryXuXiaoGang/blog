"""reader-data: export and erasure against a real database (design D13, D31, D46)."""

from __future__ import annotations

from collections.abc import AsyncGenerator
from datetime import UTC, datetime, timedelta

import httpx
import pytest
from fastapi import FastAPI
from sqlalchemy import event, text
from sqlalchemy.ext.asyncio import AsyncSession

from app.content.interactions.data_service import erase_reader
from app.content.interactions.models import PostFavorite, PostLike
from app.content.models import PostStatus
from app.core.readers import Reader, lock_account
from app.core.readers.models import DeletedAccount
from tests.integration.admin_client import build_app
from tests.integration.overlap import overlapped
from tests.integration.posts_factory import make_post
from tests.integration.reader_client import OTHER_READER, READER, reader_client, reader_token

_T = datetime(2026, 1, 1, 8, 0, tzinfo=UTC)
_EXPORT = "/api/v1/me/export"
_DATA = "/api/v1/me/data"
_TABLES = ("readers", "post_likes", "post_favorites")
_NOTHING: dict[str, object] = {
    "nickname": None,
    "likes": [],
    "favorites": [],
    "comments": [],
    "reports": [],
    "blocked": False,
}


def _as(sub: str, **claims: object) -> dict[str, str]:
    return {"Cookie": f"cx_access={reader_token(sub, **claims)}"}


@pytest.fixture
def app(postgres_url: str) -> FastAPI:
    # likes and favorites stay switched off: these endpoints do not depend on them (D31)
    app = build_app(postgres_url)
    assert app.state.settings.reactions_enabled is False
    app.state.clock = lambda: _T
    return app


@pytest.fixture
async def reader(postgres_url: str, app: FastAPI) -> AsyncGenerator[httpx.AsyncClient]:
    async with reader_client(postgres_url, app=app) as client:
        yield client


async def _keep(
    session: AsyncSession, *slugs: str, user_id: str = READER, blocked_at: datetime | None = None
) -> None:
    """The account has a nickname, and likes and favorites these posts, each a minute later."""
    session.add(
        Reader(
            user_id=user_id,
            nickname=f"昵称{user_id[-1]}",
            nickname_rev=3,
            trusted=True,
            blocked_at=blocked_at,
        )
    )
    for minute, slug in enumerate(slugs):
        post_id = (
            await session.execute(
                text("SELECT post_id FROM post_slugs WHERE slug = :slug"), {"slug": slug}
            )
        ).scalar_one()
        at = _T + timedelta(minutes=minute)
        session.add(PostLike(post_id=post_id, user_id=user_id, created_at=at))
        session.add(PostFavorite(post_id=post_id, user_id=user_id, created_at=at))
    await session.commit()


async def _rows(session: AsyncSession, user_id: str = READER) -> dict[str, int]:
    await session.rollback()
    return {
        table: (
            await session.execute(
                text(f"SELECT count(*) FROM {table} WHERE user_id = :user"),  # noqa: S608
                {"user": user_id},
            )
        ).scalar_one()
        for table in _TABLES
    }


async def test_导出__只含本人(reader: httpx.AsyncClient, db_session: AsyncSession) -> None:
    await make_post(db_session, "a", title="甲篇", published_at=_T, old_slugs=["old-a"])
    await make_post(db_session, "b", title="乙篇", published_at=_T)
    await _keep(db_session, "a")
    await _keep(db_session, "a", "b", user_id=OTHER_READER)

    response = await reader.get(_EXPORT)

    assert response.status_code == 200, response.text
    assert response.headers["Content-Disposition"] == 'attachment; filename="blog-data.json"'
    assert response.headers["Content-Type"] == "application/json"
    assert response.headers["Cache-Control"] == "private, no-store"
    assert response.json() == {
        **_NOTHING,
        "nickname": "昵称9",
        "likes": [{"slug": "a", "title": "甲篇", "likedAt": "2026-01-01T08:00:00Z"}],
        "favorites": [{"slug": "a", "title": "甲篇", "favoritedAt": "2026-01-01T08:00:00Z"}],
    }
    assert READER not in response.text and OTHER_READER not in response.text


async def test_导出__下线文章不给标题地址(
    reader: httpx.AsyncClient, db_session: AsyncSession
) -> None:
    await make_post(db_session, "open", published_at=_T)
    gone = await make_post(db_session, "gone-slug", title="下线的标题", published_at=_T)
    await make_post(
        db_session, "draft-slug", title="草稿的标题", status=PostStatus.DRAFT, published_at=None
    )
    await _keep(db_session, "open", "gone-slug", "draft-slug")
    gone.status = PostStatus.UNPUBLISHED
    await db_session.commit()

    response = await reader.get(_EXPORT)

    exported = response.json()
    for kind, time in (("likes", "likedAt"), ("favorites", "favoritedAt")):
        # newest first
        assert exported[kind] == [
            {"slug": None, "title": None, time: "2026-01-01T08:02:00Z"},
            {"slug": None, "title": None, time: "2026-01-01T08:01:00Z"},
            {"slug": "open", "title": "open", time: "2026-01-01T08:00:00Z"},
        ]
    for hidden in ("下线的标题", "草稿的标题", "gone-slug", "draft-slug"):
        assert hidden not in response.text


async def test_导出__没有数据时为空_不建资料也不改昵称(
    app: FastAPI, reader: httpx.AsyncClient, db_session: AsyncSession
) -> None:
    assert (await reader.get(_EXPORT)).json() == _NOTHING
    assert await _rows(db_session) == dict.fromkeys(_TABLES, 0)

    await _keep(db_session)
    statements: list[str] = []
    engine = app.state.session_factory.kw["bind"].sync_engine
    event.listen(
        engine, "before_cursor_execute", lambda _c, _cur, sql, *_: statements.append(sql.lstrip())
    )
    renamed = await reader.get(_EXPORT, headers=_as(READER, nickname="新", nickname_rev=9))

    assert renamed.json()["nickname"] == "昵称9"
    assert statements and all(sql.startswith("SELECT") for sql in statements)


async def test_导出__说明是否被禁止评论(
    reader: httpx.AsyncClient, db_session: AsyncSession
) -> None:
    await _keep(db_session, blocked_at=_T)
    assert (await reader.get(_EXPORT)).json()["blocked"] is True


async def test_超过次数__第6次429(app: FastAPI, reader: httpx.AsyncClient) -> None:
    for _ in range(5):
        assert (await reader.get(_EXPORT)).status_code == 200
    app.state.clock = lambda: _T + timedelta(minutes=20)

    refused = await reader.get(_EXPORT)

    assert refused.status_code == 429
    assert refused.headers["Retry-After"] == "2400"
    assert refused.headers["content-type"] == "application/problem+json"
    assert "Content-Disposition" not in refused.headers
    assert refused.json()["code"] == "export_busy"
    assert refused.json()["retryAfterSeconds"] == 2400
    # another account has its own allowance, and erasing is not limited by it
    assert (await reader.get(_EXPORT, headers=_as(OTHER_READER))).status_code == 200
    assert (await reader.delete(_DATA)).status_code == 204

    app.state.clock = lambda: _T + timedelta(hours=1)
    assert (await reader.get(_EXPORT)).status_code == 200


def test_超过次数__计数随其他账号计数一起清除(app: FastAPI) -> None:
    assert app.state.export_rate in app.state.account_counters


async def test_确认删除__赞数减一收藏为空(postgres_url: str, db_session: AsyncSession) -> None:
    await make_post(db_session, "a", published_at=_T)
    await _keep(db_session, "a")
    await _keep(db_session, "a", user_id=OTHER_READER)
    app = build_app(postgres_url, reactions_enabled=True)

    async with reader_client(postgres_url, app=app) as reader:
        assert (await reader.get("/api/v1/posts/a/likes")).json() == {"likes": 2}
        erased = await reader.delete(_DATA)
        assert (erased.status_code, erased.content) == (204, b"")
        assert (await reader.get("/api/v1/posts/a/likes")).json() == {"likes": 1}
        assert (await reader.get("/api/v1/me/favorites")).json()["total"] == 0
        assert (await reader.get(_EXPORT)).json() == _NOTHING
        # nothing to erase is no error
        assert (await reader.delete(_DATA)).status_code == 204

    assert await _rows(db_session) == dict.fromkeys(_TABLES, 0)
    assert await _rows(db_session, OTHER_READER) == dict.fromkeys(_TABLES, 1)


async def test_禁止评论的读者删除后仍禁止(
    reader: httpx.AsyncClient, db_session: AsyncSession
) -> None:
    await make_post(db_session, "a", published_at=_T)
    await _keep(db_session, "a", blocked_at=_T)

    for _ in range(2):
        assert (await reader.delete(_DATA)).status_code == 204

    assert await _rows(db_session) == {"readers": 1, "post_likes": 0, "post_favorites": 0}
    kept = (
        await db_session.execute(
            text(
                "SELECT blocked_at, nickname, nickname_rev, trusted, updated_at = created_at"
                " FROM readers"
            )
        )
    ).one()
    assert tuple(kept) == (_T, None, 0, False, True)
    assert (await reader.get(_EXPORT)).json() == {**_NOTHING, "blocked": True}


async def test_清除读者__注销时连禁止记录也删_可重复且不自己提交(
    db_session: AsyncSession,
) -> None:
    await make_post(db_session, "a", published_at=_T)
    await _keep(db_session, "a", blocked_at=_T)
    await _keep(db_session, "a", user_id=OTHER_READER)

    await erase_reader(db_session, READER, keep_block=False)
    # `_rows` rolls back first
    assert await _rows(db_session) == dict.fromkeys(_TABLES, 1)

    for _ in range(2):
        await erase_reader(db_session, READER, keep_block=False)
    await db_session.commit()
    assert await _rows(db_session) == dict.fromkeys(_TABLES, 0)
    assert await _rows(db_session, OTHER_READER) == dict.fromkeys(_TABLES, 1)


async def test_删除失败__什么都没删(
    reader: httpx.AsyncClient, db_session: AsyncSession, monkeypatch: pytest.MonkeyPatch
) -> None:
    await make_post(db_session, "a", published_at=_T)
    await _keep(db_session, "a")

    async def broken(*args: object, **kwargs: object) -> None:
        raise RuntimeError("broken")

    # the last step of the erasure
    monkeypatch.setattr("app.content.interactions.data_service.erase_reader_row", broken)
    assert (await reader.delete(_DATA)).status_code == 500

    assert await _rows(db_session) == dict.fromkeys(_TABLES, 1)


async def test_删除自己的数据__等同一账号的写操作完成(
    reader: httpx.AsyncClient, db_session: AsyncSession
) -> None:
    await make_post(db_session, "a", published_at=_T)
    # a write in progress: it has the account's lock and commits after the erasure was asked for
    await lock_account(db_session, READER)
    db_session.add(Reader(user_id=READER))
    await db_session.flush()

    responses = await overlapped(db_session, reader.delete(_DATA))

    assert [r.status_code for r in responses] == [204]
    assert await _rows(db_session) == dict.fromkeys(_TABLES, 0)


async def test_导出与删除__未登录401_别的来源403_已注销401(
    reader: httpx.AsyncClient, db_session: AsyncSession
) -> None:
    await make_post(db_session, "a", published_at=_T)
    await _keep(db_session, "a")

    anonymous = {"Cookie": ""}
    assert (await reader.get(_EXPORT, headers=anonymous)).status_code == 401
    assert (await reader.delete(_DATA, headers=anonymous)).status_code == 401
    foreign = await reader.delete(_DATA, headers={"Origin": "https://evil.example"})
    assert foreign.status_code == 403
    assert await _rows(db_session) == dict.fromkeys(_TABLES, 1)

    db_session.add(DeletedAccount(user_id=READER))
    await db_session.commit()
    assert (await reader.get(_EXPORT)).status_code == 401
    assert (await reader.delete(_DATA)).status_code == 401

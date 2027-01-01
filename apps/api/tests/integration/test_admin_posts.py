"""The author creates, lists and reads posts."""

from __future__ import annotations

import asyncio
import uuid
from datetime import UTC, datetime, timedelta

import httpx
import pytest
from sqlalchemy import func, select, text
from sqlalchemy.ext.asyncio import AsyncSession

from app.content.models import PostWorkingCopy
from app.core.quota import lock_quota
from tests.integration.admin_client import (
    SITE,
    WRITER,
    WRITER_B,
    add_writer,
    admin_client,
    build_app,
)
from tests.integration.overlap import overlapped
from tests.integration.posts_factory import make_post

_POSTS = "/api/v1/admin/posts"
_SAVED = {"slug": "", "title": "改过", "summary": "", "bodyMarkdown": ""}
_T0 = datetime(2026, 1, 1, tzinfo=UTC)
_SUMMARY_FIELDS = {
    "id",
    "status",
    "version",
    "slug",
    "title",
    "summary",
    "tags",
    "language",
    "hasUnpublishedChanges",
    "publishedAt",
    "publicUpdatedAt",
    "publicSlug",
    "publicUrl",
    "createdAt",
    "savedAt",
    "review",
}


async def _count_copies(session: AsyncSession) -> int:
    statement = select(func.count()).select_from(PostWorkingCopy)
    return (await session.scalars(statement)).one()


def _assert_problem(response: httpx.Response, status: int, code: str) -> None:
    assert response.status_code == status, response.text
    assert response.headers["content-type"].startswith("application/problem+json")
    assert response.json()["code"] == code


async def test_新建与读取文章__只有标题的草稿(postgres_url: str) -> None:
    post_id = str(uuid.uuid4())
    async with admin_client(postgres_url) as client:
        created = await client.post(_POSTS, json={"id": post_id, "title": "开头"})
        read = await client.get(f"{_POSTS}/{post_id}")

    assert created.status_code == 201, created.text
    body = created.json()
    assert set(body) == _SUMMARY_FIELDS | {"bodyMarkdown", "readingMinutes"}
    saved_at = body.pop("savedAt")
    assert saved_at == body.pop("createdAt")
    assert datetime.fromisoformat(saved_at).utcoffset() == timedelta(0)
    assert body == {
        "id": post_id,
        "status": "draft",
        "version": 1,
        "slug": "",
        "title": "开头",
        "summary": "",
        "bodyMarkdown": "",
        "tags": [],
        "language": "zh",
        "hasUnpublishedChanges": False,
        "publishedAt": None,
        "publicUpdatedAt": None,
        "publicSlug": None,
        "publicUrl": None,
        "review": None,
        "readingMinutes": 1,
    }
    assert read.status_code == 200
    assert read.json() == created.json()
    assert read.headers["cache-control"] == "private, no-store"
    assert "access-control-allow-origin" not in read.headers


async def test_新建与读取文章__空正文的阅读时长(postgres_url: str) -> None:
    post_id = str(uuid.uuid4())
    async with admin_client(postgres_url) as client:
        created = await client.post(_POSTS, json={"id": post_id, "title": "开头"})
        read = await client.get(f"{_POSTS}/{post_id}")

    assert (created.json()["readingMinutes"], read.json()["readingMinutes"]) == (1, 1)


async def test_新建与读取文章__阅读时长按编辑中的正文计算(
    postgres_url: str, db_session: AsyncSession
) -> None:
    copy = PostWorkingCopy(body_markdown="字" * 600 + " word" * 200)
    db_session.add(copy)
    await db_session.commit()

    async with admin_client(postgres_url) as client:
        read = await client.get(f"{_POSTS}/{copy.id}")

    assert read.status_code == 200, read.text
    assert read.json()["readingMinutes"] == 3
    assert read.json()["bodyMarkdown"] == copy.body_markdown


async def test_新建与读取文章__空列表(postgres_url: str) -> None:
    async with admin_client(postgres_url) as client:
        response = await client.get(_POSTS)

    assert response.status_code == 200
    assert response.json() == {"items": [], "page": 1, "pageSize": 10, "total": 0}


async def test_新建与读取文章__不存在的文章(postgres_url: str) -> None:
    async with admin_client(postgres_url) as client:
        response = await client.get(f"{_POSTS}/{uuid.uuid4()}")

    _assert_problem(response, 404, "not_found")


async def test_新建与读取文章__列表按保存时间倒序分页且不带正文(
    postgres_url: str, db_session: AsyncSession
) -> None:
    low, high = uuid.UUID(int=1), uuid.UUID(int=2)
    # creation order is the reverse of saving order, and two share a saving time
    for post_id, title, created, saved in [
        (uuid.uuid4(), "最早保存", 3, 1),
        (high, "同时乙", 2, 2),
        (low, "同时甲", 2, 2),
        (uuid.uuid4(), "最近保存", 1, 3),
    ]:
        db_session.add(
            PostWorkingCopy(
                id=post_id,
                title=title,
                body_markdown="正文",
                created_at=_T0 + timedelta(days=created),
                updated_at=_T0 + timedelta(days=saved),
            )
        )
    await db_session.commit()

    async with admin_client(postgres_url) as client:
        everything = await client.get(_POSTS)
        second = await client.get(_POSTS, params={"page": 2, "page_size": 3})
        far = await client.get(_POSTS, params={"page": 10**30})
        too_big = await client.get(_POSTS, params={"page_size": 51})

    assert everything.status_code == 200, everything.text
    items = everything.json()["items"]
    assert [item["title"] for item in items] == ["最近保存", "同时甲", "同时乙", "最早保存"]
    assert all(set(item) == _SUMMARY_FIELDS for item in items)
    assert second.json() == {"items": items[3:], "page": 2, "pageSize": 3, "total": 4}
    assert far.status_code == 200, far.text
    assert (far.json()["items"], far.json()["total"]) == ([], 4)
    _assert_problem(too_big, 400, "validation_failed")


@pytest.mark.parametrize(
    ("status", "edits", "changed"),
    [
        ("published", {}, False),
        ("published", {"title": " 标题\n", "summary": "摘要 ", "slug": " hello "}, False),
        ("published", {"title": "新标题"}, True),
        ("published", {"summary": "新摘要"}, True),
        ("published", {"slug": "new-address"}, True),
        ("published", {"body_markdown": "正文\n"}, True),
        ("unpublished", {}, False),
        ("unpublished", {"title": "新标题"}, True),
    ],
)
async def test_新建与读取文章__发布过的文章带线上信息(
    postgres_url: str,
    db_session: AsyncSession,
    status: str,
    edits: dict[str, str],
    changed: bool,
) -> None:
    post = await make_post(
        db_session,
        "hello",
        status=status,
        published_at=_T0,
        updated_at=_T0 + timedelta(days=1),
        title="标题",
        body="正文",
        old_slugs=["former"],
    )
    working = {"title": "标题", "summary": "摘要", "slug": "hello", "body_markdown": "正文"}
    db_session.add(PostWorkingCopy(id=post.id, **(working | edits)))
    await db_session.commit()

    async with admin_client(postgres_url) as client:
        read = await client.get(f"{_POSTS}/{post.id}")
        listed = await client.get(_POSTS)

    assert read.status_code == 200, read.text
    body = read.json()
    assert body["status"] == status
    assert body["hasUnpublishedChanges"] is changed
    assert body["publicSlug"] == "hello"
    assert body["publicUrl"] == (f"{SITE}/posts/hello/" if status == "published" else None)
    assert datetime.fromisoformat(body["publishedAt"]) == _T0
    assert datetime.fromisoformat(body["publicUpdatedAt"]) == _T0 + timedelta(days=1)
    assert listed.json()["total"] == 1
    assert listed.json()["items"] == [{key: body[key] for key in _SUMMARY_FIELDS}]


async def test_重复新建不产生重复草稿__响应丢失后重发(
    postgres_url: str, db_session: AsyncSession
) -> None:
    post_id = uuid.uuid4()
    original = {"id": str(post_id), "title": "最初", "bodyMarkdown": "最初的正文"}
    async with admin_client(postgres_url) as client:
        first = await client.post(_POSTS, json=original)
        copy = await db_session.get_one(PostWorkingCopy, post_id)
        copy.title, copy.body_markdown, copy.version = "改过", "改过的正文", 3
        await db_session.commit()
        again = await client.post(_POSTS, json=original)
        listed = await client.get(_POSTS)

    assert (first.status_code, again.status_code) == (201, 200), again.text
    body = again.json()
    assert (body["title"], body["bodyMarkdown"], body["version"]) == ("改过", "改过的正文", 3)
    assert listed.json()["total"] == 1


async def test_重复新建不产生重复草稿__两个相同请求同时到达(
    postgres_url: str, db_session: AsyncSession
) -> None:
    payload = {"id": str(uuid.uuid4()), "title": "开头"}
    # readers still pass this lock while inserts wait, so both requests see no draft and then
    # try to insert it at the same moment
    await db_session.execute(text("LOCK TABLE post_working_copies IN SHARE MODE"))
    waiting = text(
        "SELECT count(*) FROM pg_locks "
        "WHERE NOT granted AND relation = 'post_working_copies'::regclass"
    )

    async with admin_client(postgres_url) as client:
        requests = [asyncio.create_task(client.post(_POSTS, json=payload)) for _ in range(2)]
        for _ in range(1000):  # about ten seconds
            if (await db_session.execute(waiting)).scalar_one() == 2:
                break
            await asyncio.sleep(0.01)
        else:
            pytest.fail("the two requests never waited to insert together")
        await db_session.commit()
        responses = await asyncio.gather(*requests)

    assert sorted(r.status_code for r in responses) == [200, 201], [r.text for r in responses]
    assert responses[0].json() == responses[1].json()
    assert await _count_copies(db_session) == 1


@pytest.mark.parametrize("payload", [{}, {"id": "abc"}], ids=["缺编号", "abc"])
async def test_重复新建不产生重复草稿__编号不合格(
    postgres_url: str, db_session: AsyncSession, payload: dict[str, str]
) -> None:
    async with admin_client(postgres_url) as client:
        response = await client.post(_POSTS, json={**payload, "title": "开头"})

    _assert_problem(response, 400, "validation_failed")
    assert [e["field"] for e in response.json()["errors"]] == ["id"]
    assert await _count_copies(db_session) == 0


async def test_字段限制与错误定位__新建拒绝多余字段(
    postgres_url: str, db_session: AsyncSession
) -> None:
    async with admin_client(postgres_url) as client:
        response = await client.post(_POSTS, json={"id": str(uuid.uuid4()), "version": 1})

    _assert_problem(response, 400, "validation_failed")
    assert await _count_copies(db_session) == 0


async def test_重复新建不产生重复草稿__编号被没有工作稿的文章占用(
    postgres_url: str, db_session: AsyncSession
) -> None:
    post = await make_post(db_session, "taken", published_at=_T0)

    async with admin_client(postgres_url) as client:
        response = await client.post(_POSTS, json={"id": str(post.id), "title": "开头"})

    _assert_problem(response, 409, "id_in_use")
    assert await _count_copies(db_session) == 0


async def test_删除草稿__已删除的编号不能新建也读不到(
    postgres_url: str, db_session: AsyncSession
) -> None:
    copy = PostWorkingCopy(deleted_at=_T0)
    db_session.add(copy)
    await db_session.commit()

    async with admin_client(postgres_url) as client:
        created = await client.post(_POSTS, json={"id": str(copy.id), "title": "开头"})
        read = await client.get(f"{_POSTS}/{copy.id}")
        listed = await client.get(_POSTS)

    _assert_problem(created, 410, "post_deleted")
    _assert_problem(read, 404, "not_found")
    assert (listed.json()["items"], listed.json()["total"]) == ([], 0)
    await db_session.refresh(copy)
    assert (copy.title, copy.deleted_at) == ("", _T0)


_USED = "/api/v1/admin/tags"


async def test_用过的标签只给作者__含草稿里的标签(
    postgres_url: str, db_session: AsyncSession
) -> None:
    db_session.add(PostWorkingCopy(tags=["秘密"]))
    await db_session.commit()

    async with admin_client(postgres_url) as author:
        listed = await author.get(_USED)
    async with admin_client(postgres_url, cookie=None) as anonymous:
        refused = await anonymous.get(_USED)

    assert listed.status_code == 200, listed.text
    assert listed.json() == {"items": ["秘密"]}
    assert listed.headers["cache-control"] == "private, no-store"
    _assert_problem(refused, 401, "unauthenticated")
    assert "秘密" not in refused.text


async def test_用过的标签只给作者__线上与编辑内容合并并按篇数从多到少(
    postgres_url: str, db_session: AsyncSession
) -> None:
    # one post counts once, however many of its two versions hold the tag
    first = await make_post(db_session, "a", published_at=_T0, tags=["常用", "只在线上"])
    second = await make_post(
        db_session, "b", status="unpublished", published_at=_T0, tags=["下线的"]
    )
    db_session.add_all(
        [
            PostWorkingCopy(id=first.id, tags=["常用", " 只在草稿 "]),
            PostWorkingCopy(id=second.id, tags=["常用"]),
            PostWorkingCopy(tags=["常用", "下线的"]),
            PostWorkingCopy(tags=["常用"]),
            PostWorkingCopy(tags=["只在草稿"]),
            PostWorkingCopy(tags=["只在草稿"]),
            PostWorkingCopy(tags=["删掉的"], deleted_at=_T0),
        ]
    )
    await db_session.commit()

    async with admin_client(postgres_url) as client:
        listed = await client.get(_USED)

    # 4, 3, 2 and 1 posts
    assert listed.json() == {"items": ["常用", "只在草稿", "下线的", "只在线上"]}


async def test_用过的标签只给作者__写法取最新发布的线上写法且同数按键排序(
    postgres_url: str, db_session: AsyncSession
) -> None:
    older = await make_post(db_session, "a", published_at=_T0, tags=["fastapi"])
    newer = await make_post(db_session, "b", published_at=_T0 + timedelta(days=1), tags=["FastAPI"])
    # saved after both, and still not what readers see
    db_session.add_all(
        [
            PostWorkingCopy(id=older.id, tags=["fastapi"], updated_at=_T0 + timedelta(days=3)),
            PostWorkingCopy(id=newer.id, tags=["FASTAPI"], updated_at=_T0 + timedelta(days=2)),
            # tags no reader sees: the last saved writing
            PostWorkingCopy(tags=["vue", "b"], updated_at=_T0),
            PostWorkingCopy(tags=["Vue", "a"], updated_at=_T0 + timedelta(days=1)),
        ]
    )
    await db_session.commit()

    async with admin_client(postgres_url) as client:
        listed = await client.get(_USED)

    # two posts each, then one each, by the matching key
    assert listed.json() == {"items": ["FastAPI", "Vue", "a", "b"]}


@pytest.mark.parametrize(("sent", "stored"), [({}, "zh"), ({"language": "en"}, "en")])
async def test_语言随草稿与发布版本走__新建时记下语言_没带记中文(
    postgres_url: str, sent: dict[str, str], stored: str
) -> None:
    post_id = str(uuid.uuid4())
    async with admin_client(postgres_url) as client:
        created = await client.post(_POSTS, json={"id": post_id, "title": "示例", **sent})
        read = await client.get(f"{_POSTS}/{post_id}")
        listed = await client.get(_POSTS)

    assert created.status_code == 201, created.text
    assert created.json()["language"] == stored
    assert read.json()["language"] == stored
    assert listed.json()["items"][0]["language"] == stored


_DRAFTS_FULL = "草稿已达 100 篇，删掉一些再建"


async def _add_drafts(
    session: AsyncSession, count: int, *, user_id: str | None, created_at: datetime = _T0
) -> list[str]:
    """Made on a day long gone unless told otherwise, so that they leave today's allowance."""
    copies = [
        PostWorkingCopy(id=uuid.uuid4(), user_id=user_id, created_at=created_at)
        for _ in range(count)
    ]
    session.add_all(copies)
    await session.commit()
    return [str(copy.id) for copy in copies]


def _new_post() -> dict[str, str]:
    return {"id": str(uuid.uuid4()), "title": "新的一篇"}


async def test_草稿数量上限__到达上限(postgres_url: str, db_session: AsyncSession) -> None:
    await add_writer(db_session, WRITER)
    drafts = await _add_drafts(db_session, 100, user_id=WRITER)

    async with admin_client(postgres_url, sub=WRITER, open_writing=True) as writer:
        refused = await writer.post(_POSTS, json=_new_post())
        saved = await writer.put(f"{_POSTS}/{drafts[0]}", json={**_SAVED, "version": 1})

    _assert_problem(refused, 409, "draft_limit")
    assert refused.json()["message"] == _DRAFTS_FULL
    assert refused.json()["params"] == {"limit": 100}
    # a draft already there is saved as before
    assert saved.status_code == 200, saved.text
    assert await _count_copies(db_session) == 100


async def test_草稿数量上限__发布过的已删除的和别人的不计(
    postgres_url: str, db_session: AsyncSession
) -> None:
    await add_writer(db_session, WRITER)
    await _add_drafts(db_session, 99, user_id=WRITER)
    await _add_drafts(db_session, 5, user_id=WRITER_B)
    published = await make_post(db_session, "out", published_at=_T0)
    taken_down = await make_post(db_session, "down", status="unpublished", published_at=_T0)
    db_session.add_all(
        [
            PostWorkingCopy(id=published.id, user_id=WRITER),
            PostWorkingCopy(id=taken_down.id, user_id=WRITER),
            PostWorkingCopy(user_id=WRITER, deleted_at=_T0),
        ]
    )
    await db_session.commit()

    async with admin_client(postgres_url, sub=WRITER, open_writing=True) as writer:
        accepted = await writer.post(_POSTS, json=_new_post())
        refused = await writer.post(_POSTS, json=_new_post())

    assert accepted.status_code == 201, accepted.text
    _assert_problem(refused, 409, "draft_limit")


async def test_草稿数量上限__删一篇后与站长(postgres_url: str, db_session: AsyncSession) -> None:
    await add_writer(db_session, WRITER)
    drafts = await _add_drafts(db_session, 100, user_id=WRITER)
    await _add_drafts(db_session, 100, user_id=None)
    app = build_app(postgres_url, open_writing=True)

    async with admin_client(postgres_url, app=app, sub=WRITER) as writer:
        removed = await writer.post(f"{_POSTS}/{drafts[0]}/delete", json={"version": 1})
        after_delete = await writer.post(_POSTS, json=_new_post())
    async with admin_client(postgres_url, app=app) as owner:
        owners = await owner.post(_POSTS, json=_new_post())

    assert removed.status_code == 204, removed.text
    assert after_delete.status_code == 201, after_delete.text
    assert owners.status_code == 201, owners.text


async def test_草稿数量上限__到达上限时重发与占用的编号照原样回答(
    postgres_url: str, db_session: AsyncSession
) -> None:
    await add_writer(db_session, WRITER)
    drafts = await _add_drafts(db_session, 100, user_id=WRITER)
    [others] = await _add_drafts(db_session, 1, user_id=WRITER_B)
    deleted = PostWorkingCopy(user_id=WRITER, deleted_at=_T0)
    db_session.add(deleted)
    await db_session.commit()

    async with admin_client(postgres_url, sub=WRITER, open_writing=True) as writer:
        resent = await writer.post(_POSTS, json={"id": drafts[0], "title": "开头"})
        gone = await writer.post(_POSTS, json={"id": str(deleted.id), "title": "开头"})
        taken = await writer.post(_POSTS, json={"id": others, "title": "开头"})

    assert resent.status_code == 200, resent.text
    _assert_problem(gone, 410, "post_deleted")
    _assert_problem(taken, 409, "id_in_use")


async def test_草稿数量上限__到达上限时并发新建只成一篇(
    postgres_url: str, db_session: AsyncSession
) -> None:
    await add_writer(db_session, WRITER)
    await _add_drafts(db_session, 99, user_id=WRITER)

    async with admin_client(postgres_url, sub=WRITER, open_writing=True) as writer:
        responses = await overlapped(
            db_session,
            writer.post(_POSTS, json=_new_post()),
            writer.post(_POSTS, json=_new_post()),
        )

    assert sorted(r.status_code for r in responses) == [201, 409]
    assert await _count_copies(db_session) == 100


_DAY_FULL = "今天新建的草稿已达 50 篇，明天 00:00 后恢复"
# 23:00 in Shanghai on 1 January 2030
_NOW = datetime(2030, 1, 1, 15, 0, tzinfo=UTC)
_MIDNIGHT = _NOW + timedelta(hours=1)


def _assert_day_full(response: httpx.Response) -> None:
    _assert_problem(response, 429, "daily_draft_limit")
    assert response.json()["message"] == _DAY_FULL
    assert response.json()["params"] == {"limit": 50}
    assert response.headers["retry-after"] == "3600"


async def test_每天新建草稿的上限__反复新建再删除(
    postgres_url: str, db_session: AsyncSession
) -> None:
    await add_writer(db_session, WRITER)
    app = build_app(postgres_url, open_writing=True)
    now = _NOW
    app.state.clock = lambda: now

    async with admin_client(postgres_url, app=app, sub=WRITER) as writer:
        for _ in range(50):
            post = _new_post()
            created = await writer.post(_POSTS, json=post)
            removed = await writer.post(f"{_POSTS}/{post['id']}/delete", json={"version": 1})
            assert (created.status_code, removed.status_code) == (201, 204), created.text
        refused = await writer.post(_POSTS, json=_new_post())
        rows = await _count_copies(db_session)
        now = _MIDNIGHT
        next_day = await writer.post(_POSTS, json=_new_post())

    _assert_day_full(refused)
    assert rows == 50
    assert next_day.status_code == 201, next_day.text


async def test_每天新建草稿的上限__重复提交同一编号不计(
    postgres_url: str, db_session: AsyncSession
) -> None:
    await add_writer(db_session, WRITER)
    drafts = await _add_drafts(db_session, 49, user_id=WRITER, created_at=_NOW)
    # yesterday's and another writer's leave the day as it is
    await _add_drafts(
        db_session, 5, user_id=WRITER, created_at=_MIDNIGHT - timedelta(days=1, seconds=1)
    )
    await _add_drafts(db_session, 5, user_id=WRITER_B, created_at=_NOW)
    app = build_app(postgres_url, open_writing=True)
    app.state.clock = lambda: _NOW

    async with admin_client(postgres_url, app=app, sub=WRITER) as writer:
        resent = [await writer.post(_POSTS, json={"id": drafts[0]}) for _ in range(3)]
        last = await writer.post(_POSTS, json=_new_post())
        refused = await writer.post(_POSTS, json=_new_post())
        resent_when_full = await writer.post(_POSTS, json={"id": drafts[0]})

    assert [r.status_code for r in resent] == [200, 200, 200]
    assert last.status_code == 201, last.text
    _assert_day_full(refused)
    assert resent_when_full.status_code == 200, resent_when_full.text


async def test_每天新建草稿的上限__还差一篇时并发新建只成一篇(
    postgres_url: str, db_session: AsyncSession
) -> None:
    await add_writer(db_session, WRITER)
    await _add_drafts(db_session, 49, user_id=WRITER, created_at=_NOW)
    app = build_app(postgres_url, open_writing=True)
    app.state.clock = lambda: _NOW

    async with admin_client(postgres_url, app=app, sub=WRITER) as writer:
        responses = await overlapped(
            db_session,
            writer.post(_POSTS, json=_new_post()),
            writer.post(_POSTS, json=_new_post()),
        )

    assert sorted(r.status_code for r in responses) == [201, 429]
    assert await _count_copies(db_session) == 50


async def test_每天新建草稿的上限__排队跨过零点算新的一天(
    postgres_url: str, db_session: AsyncSession
) -> None:
    await add_writer(db_session, WRITER)
    await _add_drafts(db_session, 50, user_id=WRITER, created_at=_NOW)
    app = build_app(postgres_url, open_writing=True)
    now = _NOW
    app.state.clock = lambda: now

    async with admin_client(postgres_url, app=app, sub=WRITER) as writer:
        await lock_quota(db_session, f"posts:{WRITER}")
        queued = asyncio.create_task(writer.post(_POSTS, json=_new_post()))
        waiting = text("SELECT count(*) FROM pg_locks WHERE NOT granted")
        for _ in range(1000):  # about ten seconds
            if (await db_session.execute(waiting)).scalar_one():
                break
            await asyncio.sleep(0.01)
        else:
            pytest.fail("the request never waited")
        now = _MIDNIGHT
        await db_session.commit()
        created = await queued

    assert created.status_code == 201, created.text
    # the time the day was counted by, not the database's
    assert datetime.fromisoformat(created.json()["createdAt"]) == _MIDNIGHT


async def test_每天新建草稿的上限__站长不受限(postgres_url: str, db_session: AsyncSession) -> None:
    await _add_drafts(db_session, 50, user_id=None, created_at=_NOW)
    app = build_app(postgres_url)
    app.state.clock = lambda: _NOW

    async with admin_client(postgres_url, app=app) as owner:
        created = await owner.post(_POSTS, json=_new_post())

    assert created.status_code == 201, created.text

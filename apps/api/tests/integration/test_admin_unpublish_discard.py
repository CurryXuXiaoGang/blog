"""The author takes a post offline, throws edits away, or deletes a draft never published."""

from __future__ import annotations

import uuid
from collections.abc import Sequence
from datetime import UTC, datetime

import httpx
import pytest
from sqlalchemy import func, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.content.models import Post, PostSlug, PostWorkingCopy
from tests.integration.admin_client import admin_client
from tests.integration.overlap import overlapped
from tests.integration.posts_factory import make_post

_POSTS = "/api/v1/admin/posts"
_PUBLIC = "/api/v1/posts"
_T0 = datetime(2026, 1, 1, tzinfo=UTC)
_CONTENT = {"slug": "hello", "title": "标题", "summary": "摘要", "body_markdown": "正文"}
_EMPTY = {"slug": "", "title": "", "summary": "", "bodyMarkdown": ""}


async def _draft(session: AsyncSession, *, version: int = 1, **columns: object) -> uuid.UUID:
    copy = PostWorkingCopy(version=version, **(_CONTENT | {"updated_at": _T0} | columns))
    session.add(copy)
    await session.commit()
    return copy.id


async def _published(
    session: AsyncSession,
    live: str,
    *,
    status: str = "published",
    old_slugs: Sequence[str] = (),
    version: int = 1,
    **edits: object,
) -> uuid.UUID:
    """A post first published at T0, its working copy differing from it only by `edits`."""
    post = await make_post(
        session,
        live,
        status=status,
        published_at=_T0,
        title="标题",
        body="正文",
        old_slugs=old_slugs,
    )
    content = _CONTENT | {"slug": live} | edits
    session.add(PostWorkingCopy(id=post.id, version=version, **content))
    await session.commit()
    return post.id


async def _do(
    client: httpx.AsyncClient, action: str, post_id: uuid.UUID, version: int
) -> httpx.Response:
    return await client.post(f"{_POSTS}/{post_id}/{action}", json={"version": version})


async def _slugs(session: AsyncSession, post_id: uuid.UUID) -> dict[str, bool]:
    statement = select(PostSlug.slug, PostSlug.is_current).where(PostSlug.post_id == post_id)
    rows = (await session.execute(statement)).all()
    await session.rollback()
    return {slug: current for slug, current in rows}


async def _copy(session: AsyncSession, post_id: uuid.UUID) -> PostWorkingCopy:
    return await session.get_one(PostWorkingCopy, post_id, populate_existing=True)


def _time(value: str) -> datetime:
    return datetime.fromisoformat(value)


def _assert_problem(response: httpx.Response, status: int, code: str) -> None:
    assert response.status_code == status, response.text
    assert response.headers["content-type"].startswith("application/problem+json")
    assert response.headers["cache-control"] == "private, no-store"
    assert "access-control-allow-origin" not in response.headers
    assert response.json()["code"] == code


def _assert_private(response: httpx.Response, status: int) -> None:
    assert response.status_code == status, response.text
    assert response.headers["cache-control"] == "private, no-store"
    assert "access-control-allow-origin" not in response.headers


async def test_下线__下线立即生效_下线文章可放弃修改(
    postgres_url: str, db_session: AsyncSession
) -> None:
    post_id = await _published(db_session, "hello", version=2, title="改过的标题")

    async with admin_client(postgres_url) as client:
        before = await client.get(f"{_PUBLIC}/hello")
        offline = await _do(client, "unpublish", post_id, 2)
        gone = await client.get(f"{_PUBLIC}/hello")
        read = await client.get(f"{_POSTS}/{post_id}")
        discarded = await _do(client, "discard", post_id, 3)
        still_gone = await client.get(f"{_PUBLIC}/hello")

    assert before.status_code == 200
    _assert_private(offline, 200)
    body = offline.json()
    assert read.json() == body
    assert (body["status"], body["version"], body["title"]) == ("unpublished", 3, "改过的标题")
    assert (body["hasUnpublishedChanges"], body["publicUrl"]) == (True, None)
    assert body["publicSlug"] == "hello"
    assert _time(body["publishedAt"]) == _time(body["publicUpdatedAt"]) == _T0
    assert gone.status_code == 404
    assert discarded.status_code == 200, discarded.text
    dropped = discarded.json()
    assert (dropped["status"], dropped["version"], dropped["title"]) == ("unpublished", 4, "标题")
    assert dropped["hasUnpublishedChanges"] is False
    assert _time(dropped["publicUpdatedAt"]) == _T0
    assert still_gone.status_code == 404
    assert await _slugs(db_session, post_id) == {"hello": True}


@pytest.mark.parametrize("state", ["草稿", "已下线"])
async def test_下线__草稿与已下线文章不能下线(
    postgres_url: str, db_session: AsyncSession, state: str
) -> None:
    if state == "草稿":
        post_id = await _draft(db_session)
    else:
        post_id = await _published(db_session, "hello", status="unpublished")

    async with admin_client(postgres_url) as client:
        before = (await client.get(f"{_POSTS}/{post_id}")).json()
        response = await _do(client, "unpublish", post_id, 1)
        after = (await client.get(f"{_POSTS}/{post_id}")).json()

    _assert_problem(response, 409, "not_published")
    assert after == before


async def test_放弃修改__放弃已发布文章的修改(postgres_url: str, db_session: AsyncSession) -> None:
    edits = {"slug": "new-address", "title": "新", "summary": "新摘要", "body_markdown": "新正文"}
    post_id = await _published(db_session, "hello", old_slugs=["older"], version=5, **edits)

    async with admin_client(postgres_url) as client:
        before = await client.get(f"{_PUBLIC}/hello")
        discarded = await _do(client, "discard", post_id, 5)
        read = await client.get(f"{_POSTS}/{post_id}")
        after = await client.get(f"{_PUBLIC}/hello")

    _assert_private(discarded, 200)
    body = discarded.json()
    assert read.json() == body
    content = (body["slug"], body["title"], body["summary"], body["bodyMarkdown"])
    assert content == ("hello", "标题", "摘要", "正文")
    assert (body["status"], body["version"]) == ("published", 6)
    assert body["hasUnpublishedChanges"] is False
    assert _time(body["publishedAt"]) == _time(body["publicUpdatedAt"]) == _T0
    assert after.json() == before.json()
    assert await _slugs(db_session, post_id) == {"hello": True, "older": False}


async def test_放弃修改__草稿不能放弃(postgres_url: str, db_session: AsyncSession) -> None:
    post_id = await _draft(db_session)

    async with admin_client(postgres_url) as client:
        before = (await client.get(f"{_POSTS}/{post_id}")).json()
        response = await _do(client, "discard", post_id, 1)
        after = (await client.get(f"{_POSTS}/{post_id}")).json()

    _assert_problem(response, 409, "not_published")
    assert after == before


async def test_放弃修改__没有可放弃的改动时什么都不变(
    postgres_url: str, db_session: AsyncSession
) -> None:
    post_id = await _published(db_session, "hello", version=2, title="改过的标题")

    async with admin_client(postgres_url) as client:
        first = await _do(client, "discard", post_id, 2)
        second = await _do(client, "discard", post_id, 3)
        read = await client.get(f"{_POSTS}/{post_id}")
        # the other device still holds the version the second discard was made from
        saved = await client.put(
            f"{_POSTS}/{post_id}",
            json={"version": 3, **_EMPTY, "slug": "hello", "title": "另一台设备"},
        )

    assert first.json()["version"] == 3
    _assert_private(second, 200)
    assert second.json() == first.json() == read.json()
    assert saved.status_code == 200, saved.text
    assert saved.json()["version"] == 4


@pytest.mark.parametrize("status", ["published", "unpublished"])
async def test_放弃修改__只差首尾空白时工作稿保持原样(
    postgres_url: str, db_session: AsyncSession, status: str
) -> None:
    post_id = await _published(
        db_session, "hello", status=status, version=2, title=" 标题 ", summary="摘要 "
    )

    async with admin_client(postgres_url) as client:
        before = (await client.get(f"{_POSTS}/{post_id}")).json()
        response = await _do(client, "discard", post_id, 2)
        after = (await client.get(f"{_POSTS}/{post_id}")).json()

    _assert_private(response, 200)
    assert before["hasUnpublishedChanges"] is False
    assert response.json() == before == after
    assert (after["version"], after["title"], after["summary"]) == (2, " 标题 ", "摘要 ")


async def test_版本冲突不覆盖__过期版本不能发布_下线与放弃(
    postgres_url: str, db_session: AsyncSession
) -> None:
    post_id = await _published(db_session, "hello", version=4, title="改过的标题")

    async with admin_client(postgres_url) as client:
        before = await client.get(f"{_PUBLIC}/hello")
        stale = [await _do(client, a, post_id, 3) for a in ("publish", "unpublish", "discard")]
        after = await client.get(f"{_PUBLIC}/hello")
        read = (await client.get(f"{_POSTS}/{post_id}")).json()

    for response in stale:
        _assert_problem(response, 409, "version_conflict")
        current = response.json()["current"]
        assert (current["version"], current["status"]) == (4, "published")
    assert after.json() == before.json()
    assert (read["status"], read["version"], read["title"]) == ("published", 4, "改过的标题")


async def test_删除草稿__删除草稿_删除后的迟到请求(
    postgres_url: str, db_session: AsyncSession
) -> None:
    post_id = await _draft(db_session, version=2)

    async with admin_client(postgres_url) as client:
        deleted = await _do(client, "delete", post_id, 2)
        listed = await client.get(_POSTS)
        read = await client.get(f"{_POSTS}/{post_id}")
        created = await client.post(_POSTS, json={"id": str(post_id), "title": "标题"})
        late = await client.put(f"{_POSTS}/{post_id}", json={"version": 2, **_EMPTY})
        published = await _do(client, "publish", post_id, 2)
        offline = await _do(client, "unpublish", post_id, 2)
        discarded = await _do(client, "discard", post_id, 2)
        again = await _do(client, "delete", post_id, 2)
        after = await client.get(_POSTS)

    _assert_private(deleted, 204)
    assert deleted.content == b""
    assert (listed.json()["items"], listed.json()["total"]) == ([], 0)
    _assert_problem(read, 404, "not_found")
    _assert_problem(created, 410, "post_deleted")
    for response in (late, published, offline, discarded):
        _assert_problem(response, 404, "not_found")
    _assert_private(again, 204)
    assert after.json()["total"] == 0
    copy = await _copy(db_session, post_id)
    assert (copy.slug, copy.title, copy.summary, copy.body_markdown) == ("", "", "", "")
    assert copy.deleted_at is not None


async def test_删除草稿__发布过的不能删(postgres_url: str, db_session: AsyncSession) -> None:
    ids = [
        await _published(db_session, "live", version=2),
        await _published(db_session, "gone", status="unpublished", version=2),
    ]

    async with admin_client(postgres_url) as client:
        before = (await client.get(_POSTS)).json()
        # the second round is stale, and still says why it can never be deleted
        responses = [await _do(client, "delete", i, v) for v in (2, 1) for i in ids]
        after = (await client.get(_POSTS)).json()
        public = await client.get(f"{_PUBLIC}/live")

    for response in responses:
        _assert_problem(response, 409, "not_draft")
    assert after == before
    assert public.status_code == 200
    assert await _slugs(db_session, ids[0]) == {"live": True}
    assert await _slugs(db_session, ids[1]) == {"gone": True}


async def test_删除草稿__过期版本_不存在的编号_须带版本号(
    postgres_url: str, db_session: AsyncSession
) -> None:
    post_id = await _draft(db_session, version=3)

    async with admin_client(postgres_url) as client:
        stale = await _do(client, "delete", post_id, 2)
        unknown = await _do(client, "delete", uuid.uuid4(), 1)
        missing = await client.post(f"{_POSTS}/{post_id}/delete", json={})
        read = await client.get(f"{_POSTS}/{post_id}")

    _assert_problem(stale, 409, "version_conflict")
    current = stale.json()["current"]
    assert (current["version"], current["status"]) == (3, "draft")
    _assert_problem(unknown, 404, "not_found")
    _assert_problem(missing, 400, "validation_failed")
    assert (read.status_code, read.json()["title"]) == (200, "标题")


@pytest.mark.parametrize("action", ["unpublish", "discard", "delete"])
async def test_删除草稿__身份或来源不对(
    postgres_url: str, db_session: AsyncSession, action: str
) -> None:
    if action == "delete":
        post_id = await _draft(db_session)
    else:
        post_id = await _published(db_session, "hello", title="改过的标题")

    async with admin_client(postgres_url, cookie=None) as client:
        anonymous = await _do(client, action, post_id, 1)
    async with admin_client(postgres_url, origin="https://curryxu.com") as client:
        foreign = await _do(client, action, post_id, 1)
        read = (await client.get(f"{_POSTS}/{post_id}")).json()

    _assert_problem(anonymous, 401, "unauthenticated")
    _assert_problem(foreign, 403, "origin_not_allowed")
    assert read["version"] == 1
    assert read["status"] == ("draft" if action == "delete" else "published")


@pytest.mark.parametrize("first", ["删除", "另一个"])
@pytest.mark.parametrize("other", ["publish", "save"])
async def test_删除草稿__与发布或保存同时到达不复活(
    postgres_url: str, db_session: AsyncSession, other: str, first: str
) -> None:
    post_id = await _draft(db_session)
    edit = {"slug": "hello", "title": "后写", "summary": "摘要", "bodyMarkdown": "正文"}

    async with admin_client(postgres_url) as client:
        delete = _do(client, "delete", post_id, 1)
        rival = (
            _do(client, "publish", post_id, 1)
            if other == "publish"
            else client.put(f"{_POSTS}/{post_id}", json={"version": 1, **edit})
        )
        ahead, behind = await overlapped(
            db_session, *((delete, rival) if first == "删除" else (rival, delete))
        )
        public = await client.get(f"{_PUBLIC}/hello")

    copy = await _copy(db_session, post_id)
    if first == "删除":
        assert ahead.status_code == 204, ahead.text
        _assert_problem(behind, 404, "not_found")
        assert copy.deleted_at is not None
        assert (copy.slug, copy.title, copy.body_markdown) == ("", "", "")
        assert public.status_code == 404
        assert await db_session.get(Post, post_id) is None
    else:
        assert ahead.status_code == 200, ahead.text
        _assert_problem(behind, 409, "not_draft" if other == "publish" else "version_conflict")
        assert copy.deleted_at is None
        assert public.status_code == (200 if other == "publish" else 404)


async def test_更新时间只随公开内容变化__无内容变化的操作(
    postgres_url: str, db_session: AsyncSession
) -> None:
    post_id = await _published(db_session, "hello")
    edit = {"slug": "moved", "title": "改过的标题", "summary": "摘要", "bodyMarkdown": "正文"}

    async with admin_client(postgres_url) as client:
        saved = await client.put(f"{_POSTS}/{post_id}", json={"version": 1, **edit})
        discarded = await _do(client, "discard", post_id, 2)
        offline = await _do(client, "unpublish", post_id, 3)
        republished = await _do(client, "publish", post_id, 4)
        public = await client.get(f"{_PUBLIC}/hello")

    for response in (saved, discarded, offline, republished):
        assert response.status_code == 200, response.text
        assert _time(response.json()["publicUpdatedAt"]) == _T0
    assert republished.json()["version"] == 5
    assert _time(public.json()["updatedAt"]) == _time(public.json()["publishedAt"]) == _T0


async def _create_and_publish(client: httpx.AsyncClient, slug: str) -> uuid.UUID:
    post_id = uuid.uuid4()
    content = {"slug": slug, "title": slug, "summary": "摘要", "bodyMarkdown": "正文"}
    created = await client.post(_POSTS, json={"id": str(post_id), **content})
    assert created.status_code == 201, created.text
    published = await _do(client, "publish", post_id, 1)
    assert published.status_code == 200, published.text
    return post_id


async def test_草稿与下线文章永不对外__列表与上下篇里没有未公开文章(
    postgres_url: str, db_session: AsyncSession
) -> None:
    async with admin_client(postgres_url) as client:
        await _create_and_publish(client, "jia")
        await client.post(_POSTS, json={"id": str(uuid.uuid4()), "slug": "yi", "title": "乙"})
        bing = await _create_and_publish(client, "bing")
        await _create_and_publish(client, "ding")
        offline = await _do(client, "unpublish", bing, 2)
        listed = (await client.get(_PUBLIC)).json()
        jia = (await client.get(f"{_PUBLIC}/jia")).json()
        ding = (await client.get(f"{_PUBLIC}/ding")).json()

    assert offline.status_code == 200, offline.text
    assert [item["slug"] for item in listed["items"]] == ["ding", "jia"]
    assert listed["total"] == 2
    assert jia["next"]["slug"] == "ding"
    assert ding["previous"]["slug"] == "jia"


async def test_草稿与下线文章永不对外__直接访问与旧地址都是404(
    postgres_url: str, db_session: AsyncSession
) -> None:
    async with admin_client(postgres_url) as client:
        post_id = await _create_and_publish(client, "older")
        edit = {"slug": "gone", "title": "标题", "summary": "摘要", "bodyMarkdown": "正文"}
        await client.put(f"{_POSTS}/{post_id}", json={"version": 2, **edit})
        await _do(client, "publish", post_id, 3)
        offline = await _do(client, "unpublish", post_id, 4)
        await client.post(_POSTS, json={"id": str(uuid.uuid4()), "slug": "wip", "title": "草稿"})
        never = await client.get(f"{_PUBLIC}/never-existed")
        hidden = [await client.get(f"{_PUBLIC}/{s}") for s in ("gone", "older", "wip")]

    assert offline.status_code == 200, offline.text
    assert never.status_code == 404
    for response in hidden:
        assert response.status_code == 404, response.text
        assert "location" not in response.headers
        assert response.json() == never.json()


async def test_草稿与下线文章永不对外__对外接口不能写入(
    postgres_url: str, db_session: AsyncSession
) -> None:
    await _published(db_session, "hello")
    body = {"title": "改", "summary": "改", "bodyMarkdown": "改"}
    count = select(func.count()).select_from(Post)

    # even the author's own cookie and origin write nothing here
    async with admin_client(postgres_url) as client:
        before = (await client.get(f"{_PUBLIC}/hello")).json()
        responses = [
            await client.post(_PUBLIC, json=body),
            await client.put(f"{_PUBLIC}/hello", json=body),
            await client.delete(f"{_PUBLIC}/hello"),
        ]
        after = (await client.get(f"{_PUBLIC}/hello")).json()

    assert [r.status_code for r in responses] == [405, 405, 405]
    assert after == before
    assert (await db_session.execute(count)).scalar_one() == 1


async def test_放弃修改__只改过标签时回到线上那组(
    postgres_url: str, db_session: AsyncSession
) -> None:
    post_id = await _published(db_session, "hello", version=2, tags=["新"])
    await db_session.execute(update(Post).where(Post.id == post_id).values(tags=["旧"]))
    await db_session.commit()

    async with admin_client(postgres_url) as client:
        before = await client.get(f"{_POSTS}/{post_id}")
        discarded = await _do(client, "discard", post_id, 2)

    assert before.json()["hasUnpublishedChanges"] is True
    assert discarded.status_code == 200, discarded.text
    body = discarded.json()
    assert (body["tags"], body["version"], body["hasUnpublishedChanges"]) == (["旧"], 3, False)
    assert (await _copy(db_session, post_id)).tags == ["旧"]


async def test_删除草稿__删除后工作稿不带标签(postgres_url: str, db_session: AsyncSession) -> None:
    post_id = await _draft(db_session, tags=["秘密"])

    async with admin_client(postgres_url) as client:
        deleted = await _do(client, "delete", post_id, 1)

    assert deleted.status_code == 204, deleted.text
    assert (await _copy(db_session, post_id)).tags == []


async def test_语言随草稿与发布版本走__放弃修改(
    postgres_url: str, db_session: AsyncSession
) -> None:
    post_id = await _published(db_session, "hello", version=2, language="en")

    async with admin_client(postgres_url) as client:
        response = await _do(client, "discard", post_id, 2)

    assert response.status_code == 200, response.text
    body = response.json()
    assert (body["language"], body["version"], body["hasUnpublishedChanges"]) == ("zh", 3, False)
    assert (await _copy(db_session, post_id)).language == "zh"


async def test_语言随草稿与发布版本走__删除草稿后工作稿的语言复位(
    postgres_url: str, db_session: AsyncSession
) -> None:
    post_id = await _draft(db_session, language="en")

    async with admin_client(postgres_url) as client:
        deleted = await _do(client, "delete", post_id, 1)

    assert deleted.status_code == 204, deleted.text
    assert (await _copy(db_session, post_id)).language == "zh"

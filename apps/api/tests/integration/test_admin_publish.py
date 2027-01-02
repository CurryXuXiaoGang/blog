"""The author publishes: the working copy becomes what readers see, at an address kept for good."""

from __future__ import annotations

import uuid
from collections.abc import Iterator, Sequence
from datetime import UTC, datetime, timedelta
from typing import Any

import httpx
import pytest
from fastapi import FastAPI
from moto import mock_aws
from sqlalchemy import select, text
from sqlalchemy.ext.asyncio import AsyncSession

from app.content.models import Post, PostSlug, PostWorkingCopy
from tests.image_samples import png
from tests.integration.admin_client import (
    AUTHOR,
    SITE,
    WRITER,
    WRITER_B,
    add_writer,
    admin_client,
    build_app,
    publish_as_owner_approved,
    same_app_client,
)
from tests.integration.overlap import overlapped
from tests.integration.posts_factory import make_post, make_profile
from tests.integration.test_media_serving import BUCKET, ENDPOINT, _body, _Post, _upload

_POSTS = "/api/v1/admin/posts"
_PUBLIC = "/api/v1/posts"
_T0 = datetime(2026, 1, 1, tzinfo=UTC)
_CONTENT = {"slug": "hello", "title": "标题", "summary": "摘要", "body_markdown": "正文"}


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
    **edits: str,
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


async def _publish(client: httpx.AsyncClient, post_id: uuid.UUID, version: int) -> httpx.Response:
    return await client.post(f"{_POSTS}/{post_id}/publish", json={"version": version})


async def _slugs(session: AsyncSession, post_id: uuid.UUID) -> dict[str, bool]:
    """Every slug the post holds, and whether it is the current one."""
    statement = select(PostSlug.slug, PostSlug.is_current).where(PostSlug.post_id == post_id)
    rows = (await session.execute(statement)).all()
    await session.rollback()
    return {slug: current for slug, current in rows}


def _time(value: str) -> datetime:
    return datetime.fromisoformat(value)


def _assert_problem(response: httpx.Response, status: int, code: str) -> None:
    assert response.status_code == status, response.text
    assert response.headers["content-type"].startswith("application/problem+json")
    assert response.headers["cache-control"] == "private, no-store"
    assert "access-control-allow-origin" not in response.headers
    assert response.json()["code"] == code


def _errors(response: httpx.Response, code: str = "validation_failed") -> list[tuple[str, str]]:
    _assert_problem(response, 400, code)
    errors = response.json()["errors"]
    assert all(any("\u4e00" <= c <= "\u9fff" for c in e["message"]) for e in errors), errors
    return [(e["field"], e["code"]) for e in errors]


async def _live_tags(session: AsyncSession, post_id: uuid.UUID) -> tuple[list[str], list[str]]:
    """The tags readers get, and the keys they are looked up by."""
    statement = select(Post.tags, Post.tag_keys).where(Post.id == post_id)
    tags, keys = (await session.execute(statement)).one()
    await session.rollback()
    return list(tags), list(keys)


async def test_标签随发布生效__首次发布时整理(postgres_url: str, db_session: AsyncSession) -> None:
    typed = [" FastAPI ", "ｆａｓｔ　api", "机器  学习", "　"]
    post_id = await _draft(db_session, tags=typed)

    async with admin_client(postgres_url) as client:
        published = await _publish(client, post_id, 1)
        again = await _publish(client, post_id, 2)

    assert published.status_code == 200, published.text
    body = published.json()
    # the working copy keeps what was typed, and that alone is nothing left to publish
    assert (body["tags"], body["hasUnpublishedChanges"]) == (typed, False)
    assert again.json() == body
    assert await _live_tags(db_session, post_id) == (
        ["FastAPI", "机器 学习"],
        ["fastapi", "机器学习"],
    )


async def test_标签随发布生效__保存后读者看不到_只改标签后更新(
    postgres_url: str, db_session: AsyncSession
) -> None:
    post_id = await _draft(db_session, tags=["旧"])

    async with admin_client(postgres_url) as client:
        first = await _publish(client, post_id, 1)
        saved = await client.put(
            f"{_POSTS}/{post_id}",
            json={
                "version": 2,
                "slug": "hello",
                "title": "标题",
                "summary": "摘要",
                "bodyMarkdown": "正文",
                "tags": ["新"],
            },
        )
        listed = await client.get(_POSTS)
        before = await _live_tags(db_session, post_id)
        updated = await _publish(client, post_id, 3)
        again = await _publish(client, post_id, 4)
        public_tags = await client.get("/api/v1/tags")
        old_tag = await client.get("/api/v1/tags", params={"name": "旧"})
        old_posts = await client.get(_PUBLIC, params={"tag": "旧"})
        public_post = await client.get(f"{_PUBLIC}/hello")

    assert first.status_code == saved.status_code == 200, saved.text
    assert saved.json()["hasUnpublishedChanges"] is True
    assert listed.json()["items"][0]["hasUnpublishedChanges"] is True
    assert listed.json()["items"][0]["tags"] == ["新"]
    assert before == (["旧"], ["旧"])
    assert updated.status_code == 200, updated.text
    assert (updated.json()["version"], updated.json()["hasUnpublishedChanges"]) == (4, False)
    assert updated.json()["publicUpdatedAt"] == first.json()["publicUpdatedAt"]
    assert again.json() == updated.json()
    assert await _live_tags(db_session, post_id) == (["新"], ["新"])
    # readers get the new tag only; the web page turns the empty answer for 旧 into its 404
    assert public_tags.json()["items"] == [{"name": "新", "count": 1}]
    assert old_tag.json()["items"] == []
    assert old_posts.json()["items"] == []
    assert public_post.json()["tags"] == ["新"]


async def test_发布与更新__首次发布草稿(postgres_url: str, db_session: AsyncSession) -> None:
    post_id = await _draft(db_session)

    async with admin_client(postgres_url) as client:
        before = await client.get(f"{_PUBLIC}/hello")
        published = await _publish(client, post_id, 1)
        read = await client.get(f"{_POSTS}/{post_id}")
        public = await client.get(f"{_PUBLIC}/hello")

    assert before.status_code == 404
    assert published.status_code == 200, published.text
    assert published.headers["cache-control"] == "private, no-store"
    assert "access-control-allow-origin" not in published.headers
    body = published.json()
    assert read.json() == body
    assert (body["status"], body["version"], body["publicSlug"]) == ("published", 2, "hello")
    assert body["publicUrl"] == f"{SITE}/posts/hello/"
    assert body["hasUnpublishedChanges"] is False
    assert body["publishedAt"] == body["publicUpdatedAt"]
    assert datetime.now(UTC) - _time(body["publishedAt"]) < timedelta(minutes=5)
    assert public.status_code == 200
    live = public.json()
    assert (live["title"], live["summary"], live["bodyMarkdown"]) == ("标题", "摘要", "正文")
    assert live["url"] == body["publicUrl"]
    assert _time(live["publishedAt"]) == _time(live["updatedAt"]) == _time(body["publishedAt"])
    assert await _slugs(db_session, post_id) == {"hello": True}


async def test_发布与更新__首尾空白裁剪而正文逐字写入(
    postgres_url: str, db_session: AsyncSession
) -> None:
    code = "    code\r\n\tindented\r\n\r\n结尾\r\n  "
    post_id = await _draft(
        db_session, slug="  hello ", title=" 标题　", summary=" 摘要 ", body_markdown=code
    )

    async with admin_client(postgres_url) as client:
        published = await _publish(client, post_id, 1)
        public = await client.get(f"{_PUBLIC}/hello")
        again = await _publish(client, post_id, 2)

    assert published.status_code == 200, published.text
    assert published.json()["hasUnpublishedChanges"] is False
    live = public.json()
    assert (live["title"], live["summary"], live["slug"]) == ("标题", "摘要", "hello")
    assert live["bodyMarkdown"] == code
    # nothing changed since, so publishing again does nothing
    assert again.json() == published.json()


@pytest.mark.parametrize(
    ("columns", "expected"),
    [
        pytest.param(
            {"summary": "", "slug": "Hello World"},
            [("slug", "invalid_format"), ("summary", "required")],
            id="缺摘要且地址不合格",
        ),
        pytest.param(
            {"slug": "", "title": "", "summary": "", "body_markdown": ""},
            [
                ("slug", "required"),
                ("title", "required"),
                ("summary", "required"),
                ("bodyMarkdown", "required"),
            ],
            id="全部缺失",
        ),
        pytest.param(
            {"slug": " ", "title": "　", "summary": "\t", "body_markdown": " \r\n\t "},
            [
                ("slug", "required"),
                ("title", "required"),
                ("summary", "required"),
                ("bodyMarkdown", "required"),
            ],
            id="只有空白",
        ),
        pytest.param({"slug": "a" * 101}, [("slug", "invalid_format")], id="地址过长"),
        pytest.param({"slug": "a_b"}, [("slug", "invalid_format")], id="地址含下划线"),
    ],
)
async def test_发布与更新__缺字段不能发布(
    postgres_url: str,
    db_session: AsyncSession,
    columns: dict[str, Any],
    expected: list[tuple[str, str]],
) -> None:
    post_id = await _draft(db_session, **columns)

    async with admin_client(postgres_url) as client:
        response = await _publish(client, post_id, 1)
        listed = await client.get(_PUBLIC)
        read = await client.get(f"{_POSTS}/{post_id}")

    assert _errors(response) == expected
    assert listed.json()["items"] == []
    assert (read.json()["status"], read.json()["version"]) == ("draft", 1)


async def test_发布与更新__不合格的修改不改变读者看到的内容(
    postgres_url: str, db_session: AsyncSession
) -> None:
    post_id = await _published(db_session, "hello", title="新标题", summary="")

    async with admin_client(postgres_url) as client:
        before = await client.get(f"{_PUBLIC}/hello")
        response = await _publish(client, post_id, 1)
        after = await client.get(f"{_PUBLIC}/hello")

    assert _errors(response) == [("summary", "required")]
    assert after.json() == before.json()


async def test_发布与更新__更新已发布文章__发布修改后更新时间变晚(
    postgres_url: str, db_session: AsyncSession
) -> None:
    post_id = await _published(db_session, "hello", title="新标题", body_markdown="新正文")

    async with admin_client(postgres_url) as client:
        published = await _publish(client, post_id, 1)
        public = await client.get(f"{_PUBLIC}/hello")

    assert published.status_code == 200, published.text
    body = published.json()
    assert (body["version"], body["hasUnpublishedChanges"]) == (2, False)
    live = public.json()
    assert (live["title"], live["bodyMarkdown"]) == ("新标题", "新正文")
    assert _time(live["publishedAt"]) == _T0
    assert _time(live["updatedAt"]) > _T0
    assert _time(body["publicUpdatedAt"]) == _time(live["updatedAt"])


async def test_更新时间只随公开内容变化__无变化的发布什么也不做(
    postgres_url: str, db_session: AsyncSession
) -> None:
    post_id = await _published(db_session, "hello", version=4)

    async with admin_client(postgres_url) as client:
        before = await client.get(f"{_POSTS}/{post_id}")
        published = await _publish(client, post_id, 4)
        public = await client.get(f"{_PUBLIC}/hello")

    assert published.status_code == 200, published.text
    assert published.json() == before.json()
    assert published.json()["version"] == 4
    assert _time(public.json()["updatedAt"]) == _T0


@pytest.mark.parametrize("edits", [{}, {"title": "新标题"}], ids=["原样", "有修改"])
async def test_发布与更新__下线后再发布(
    postgres_url: str, db_session: AsyncSession, edits: dict[str, str]
) -> None:
    post_id = await _published(db_session, "hello", status="unpublished", version=3, **edits)

    async with admin_client(postgres_url) as client:
        before = await client.get(f"{_PUBLIC}/hello")
        published = await _publish(client, post_id, 3)
        public = await client.get(f"{_PUBLIC}/hello")

    assert before.status_code == 404
    assert published.status_code == 200, published.text
    assert (published.json()["status"], published.json()["version"]) == ("published", 4)
    assert _time(public.json()["publishedAt"]) == _T0
    if edits:
        assert _time(public.json()["updatedAt"]) > _T0
    else:
        assert _time(public.json()["updatedAt"]) == _T0


async def test_发布与更新__直接写库的草稿行补记首次发布时间(
    postgres_url: str, db_session: AsyncSession
) -> None:
    post = await make_post(
        db_session, "hello", status="draft", published_at=None, title="标题", body="正文"
    )
    db_session.add(PostWorkingCopy(id=post.id, **_CONTENT))
    await db_session.commit()

    async with admin_client(postgres_url) as client:
        published = await _publish(client, post.id, 1)
        public = await client.get(f"{_PUBLIC}/hello")

    assert published.status_code == 200, published.text
    assert public.status_code == 200
    assert public.json()["publishedAt"] == public.json()["updatedAt"]


async def test_地址变更在发布时生效__改地址后旧地址跳转_再改回旧地址(
    postgres_url: str, db_session: AsyncSession
) -> None:
    post_id = await _published(db_session, "a", slug="b")

    async with admin_client(postgres_url) as client:
        unchanged = await client.get(f"{_PUBLIC}/a")
        moved = await _publish(client, post_id, 1)
        new = await client.get(f"{_PUBLIC}/b")
        old = await client.get(f"{_PUBLIC}/a")
        held = await _slugs(db_session, post_id)
        saved = await client.put(
            f"{_POSTS}/{post_id}",
            json={
                "version": 2,
                "slug": "a",
                "title": "标题",
                "summary": "摘要",
                "bodyMarkdown": "正文",
            },
        )
        back = await _publish(client, post_id, 3)
        restored = await client.get(f"{_PUBLIC}/a")
        redirected = await client.get(f"{_PUBLIC}/b")

    assert unchanged.status_code == 200
    assert moved.status_code == 200, moved.text
    assert (moved.json()["publicSlug"], moved.json()["publicUrl"]) == ("b", f"{SITE}/posts/b/")
    assert new.status_code == 200
    assert (old.status_code, old.headers["location"]) == (301, f"{_PUBLIC}/b")
    assert _time(new.json()["publishedAt"]) == _T0
    assert _time(new.json()["updatedAt"]) > _T0
    assert held == {"a": False, "b": True}
    assert saved.status_code == 200, saved.text
    assert back.status_code == 200, back.text
    assert restored.status_code == 200
    assert (redirected.status_code, redirected.headers["location"]) == (301, f"{_PUBLIC}/a")
    assert await _slugs(db_session, post_id) == {"a": True, "b": False}


@pytest.mark.parametrize("taken", ["gone", "older"], ids=["当前地址", "历史地址"])
@pytest.mark.parametrize("loser", ["draft", "published"])
async def test_地址变更在发布时生效__地址被占用(
    postgres_url: str, db_session: AsyncSession, taken: str, loser: str
) -> None:
    await _published(db_session, "gone", status="unpublished", old_slugs=["older"])
    if loser == "draft":
        post_id = await _draft(db_session, slug=taken)
    else:
        post_id = await _published(db_session, "mine", slug=taken, title="新标题")

    async with admin_client(postgres_url) as client:
        before = (await client.get(_PUBLIC)).json()
        response = await _publish(client, post_id, 1)
        after = (await client.get(_PUBLIC)).json()
        read = await client.get(f"{_POSTS}/{post_id}")

    assert _errors(response, "slug_taken") == [("slug", "slug_taken")]
    assert after == before
    body = read.json()
    assert (body["status"], body["slug"], body["version"]) == (loser, taken, 1)
    assert await _slugs(db_session, post_id) == ({} if loser == "draft" else {"mine": True})


async def test_版本冲突不覆盖__过期版本不能发布_响应丢失后重试(
    postgres_url: str, db_session: AsyncSession
) -> None:
    post_id = await _draft(db_session, version=3)

    async with admin_client(postgres_url) as client:
        stale = await _publish(client, post_id, 2)
        hidden = await client.get(f"{_PUBLIC}/hello")
        first = await _publish(client, post_id, 3)
        before = await client.get(f"{_PUBLIC}/hello")
        retried = await _publish(client, post_id, 3)
        after = await client.get(f"{_PUBLIC}/hello")

    _assert_problem(stale, 409, "version_conflict")
    assert hidden.status_code == 404
    assert first.status_code == 200, first.text
    _assert_problem(retried, 409, "version_conflict")
    current = retried.json()["current"]
    assert (current["version"], current["status"]) == (4, "published")
    assert after.json() == before.json()


async def test_新建与读取文章__阅读时长按编辑中的正文计算(
    postgres_url: str, db_session: AsyncSession
) -> None:
    post = await make_post(db_session, "hello", published_at=_T0, title="标题", body="字" * 10)
    db_session.add(PostWorkingCopy(id=post.id, **(_CONTENT | {"body_markdown": "字" * 10})))
    await db_session.commit()
    edited = {"slug": "hello", "title": "标题", "summary": "摘要"}
    edited["bodyMarkdown"] = "字" * 600 + " word" * 200

    async with admin_client(postgres_url) as client:
        saved = await client.put(f"{_POSTS}/{post.id}", json={"version": 1, **edited})
        read = await client.get(f"{_POSTS}/{post.id}")
        before = await client.get(f"{_PUBLIC}/hello")
        await _publish(client, post.id, 2)
        after = await client.get(f"{_PUBLIC}/hello")

    assert (saved.json()["readingMinutes"], read.json()["readingMinutes"]) == (3, 3)
    assert before.json()["readingMinutes"] == 1
    assert after.json()["readingMinutes"] == 3


async def test_新建与读取文章__没有当前地址的文章不拼公开网址(
    postgres_url: str, db_session: AsyncSession
) -> None:
    # only possible by writing the database directly
    post = Post(
        title="标题", summary="摘要", body_markdown="", status="published", published_at=_T0
    )
    db_session.add(post)
    await db_session.flush()
    db_session.add(PostWorkingCopy(id=post.id))
    await db_session.commit()

    async with admin_client(postgres_url) as client:
        read = await client.get(f"{_POSTS}/{post.id}")

    assert read.status_code == 200, read.text
    assert (read.json()["publicSlug"], read.json()["publicUrl"]) == (None, None)


async def test_版本冲突不覆盖__发布须带版本号_删除的与不存在的编号(
    postgres_url: str, db_session: AsyncSession
) -> None:
    post_id = await _draft(db_session, deleted_at=_T0)
    kept = await _draft(db_session)

    async with admin_client(postgres_url) as client:
        deleted = await _publish(client, post_id, 1)
        unknown = await _publish(client, uuid.uuid4(), 1)
        missing = await client.post(f"{_POSTS}/{kept}/publish", json={})

    _assert_problem(deleted, 404, "not_found")
    _assert_problem(unknown, 404, "not_found")
    assert _errors(missing) == [("version", "required")]


async def test_写请求只接受本站来源__发布也要本站来源与作者身份(
    postgres_url: str, db_session: AsyncSession
) -> None:
    post_id = await _draft(db_session)

    async with admin_client(postgres_url, origin="https://curryxu.com") as client:
        foreign = await _publish(client, post_id, 1)
    async with admin_client(postgres_url, cookie=None) as client:
        anonymous = await _publish(client, post_id, 1)
        public = await client.get(f"{_PUBLIC}/hello")

    _assert_problem(foreign, 403, "origin_not_allowed")
    _assert_problem(anonymous, 401, "unauthenticated")
    assert public.status_code == 404


async def test_地址变更在发布时生效__别的数据库错误不当作地址被占用(
    postgres_url: str, db_session: AsyncSession
) -> None:
    post_id = await _draft(db_session, slug="blocked")
    await db_session.execute(
        text("ALTER TABLE post_slugs ADD CONSTRAINT tmp_blocked CHECK (slug <> 'blocked')")
    )
    await db_session.commit()
    try:
        async with admin_client(postgres_url) as client:
            response = await _publish(client, post_id, 1)
    finally:
        await db_session.execute(text("ALTER TABLE post_slugs DROP CONSTRAINT tmp_blocked"))
        await db_session.commit()

    assert response.status_code == 500, response.text
    assert await db_session.get(Post, post_id) is None


@pytest.mark.parametrize("kind", ["首次发布", "发布改地址"])
async def test_地址变更在发布时生效__同一篇同时发布两次(
    postgres_url: str, db_session: AsyncSession, kind: str
) -> None:
    if kind == "首次发布":
        post_id = await _draft(db_session, slug="b")
        expected = {"b": True}
    else:
        post_id = await _published(db_session, "a", slug="b")
        expected = {"a": False, "b": True}

    async with admin_client(postgres_url) as client:
        responses = await overlapped(
            db_session, _publish(client, post_id, 1), _publish(client, post_id, 1)
        )
        public = await client.get(f"{_PUBLIC}/b")

    assert sorted(r.status_code for r in responses) == [200, 409], [r.text for r in responses]
    _assert_problem(max(responses, key=lambda r: r.status_code), 409, "version_conflict")
    assert public.status_code == 200
    assert await _slugs(db_session, post_id) == expected


@pytest.mark.parametrize("kind", ["draft", "published"])
async def test_文章别名唯一且不复用__两篇同时发布同一地址(
    postgres_url: str, db_session: AsyncSession, kind: str
) -> None:
    if kind == "draft":
        ids = [await _draft(db_session, slug="same", title=t) for t in ("甲", "乙")]
    else:
        ids = [await _published(db_session, old, slug="same") for old in ("jia", "yi")]

    async with admin_client(postgres_url) as client:
        responses = await overlapped(db_session, *(_publish(client, i, 1) for i in ids))
        public = await client.get(f"{_PUBLIC}/same")
        listed = await client.get(_PUBLIC)

    assert sorted(r.status_code for r in responses) == [200, 400], [r.text for r in responses]
    won = 0 if responses[0].status_code == 200 else 1
    winner, loser = ids[won], ids[1 - won]
    assert _errors(responses[1 - won], "slug_taken") == [("slug", "slug_taken")]
    assert public.status_code == 200
    assert (await _slugs(db_session, winner))["same"] is True
    if kind == "draft":
        assert listed.json()["total"] == 1
        assert await db_session.get(Post, loser) is None
        assert await _slugs(db_session, loser) == {}
    else:
        old = ("jia", "yi")[1 - won]
        assert await _slugs(db_session, loser) == {old: True}
    copy = await db_session.get_one(PostWorkingCopy, loser, populate_existing=True)
    assert copy.version == 1


@pytest.mark.parametrize("first", ["保存", "发布"])
async def test_版本冲突不覆盖__同一版本的保存与发布同时到达(
    postgres_url: str, db_session: AsyncSession, first: str
) -> None:
    post_id = await _published(db_session, "hello", title="待发布")
    edit = {"slug": "hello", "title": "后写", "summary": "摘要", "bodyMarkdown": "正文"}

    async with admin_client(postgres_url) as client:
        save = client.put(f"{_POSTS}/{post_id}", json={"version": 1, **edit})
        publish = _publish(client, post_id, 1)
        ahead, behind = await overlapped(
            db_session, *((save, publish) if first == "保存" else (publish, save))
        )
        public = await client.get(f"{_PUBLIC}/hello")
        read = await client.get(f"{_POSTS}/{post_id}")

    assert ahead.status_code == 200, ahead.text
    _assert_problem(behind, 409, "version_conflict")
    assert read.json()["version"] == 2
    if first == "保存":
        assert (read.json()["title"], public.json()["title"]) == ("后写", "标题")
    else:
        assert (read.json()["title"], public.json()["title"]) == ("待发布", "待发布")


async def _live_language(session: AsyncSession, post_id: uuid.UUID) -> str:
    """The language readers get."""
    statement = select(Post.language).where(Post.id == post_id)
    language = (await session.execute(statement)).scalar_one()
    await session.rollback()
    return language


async def test_语言随草稿与发布版本走__首次发布带上语言且两个时间相同(
    postgres_url: str, db_session: AsyncSession
) -> None:
    post_id = await _draft(db_session, language="en")

    async with admin_client(postgres_url) as client:
        published = await _publish(client, post_id, 1)

    assert published.status_code == 200, published.text
    body = published.json()
    assert (body["language"], body["hasUnpublishedChanges"]) == ("en", False)
    assert body["publicUpdatedAt"] == body["publishedAt"]
    assert await _live_language(db_session, post_id) == "en"


async def test_语言随草稿与发布版本走__给已发布文章补选(
    postgres_url: str, db_session: AsyncSession
) -> None:
    post_id = await _published(db_session, "hello")
    content = {"slug": "hello", "title": "标题", "summary": "摘要", "bodyMarkdown": "正文"}

    async with admin_client(postgres_url) as client:
        url = f"{_POSTS}/{post_id}"
        saved = await client.put(url, json={"version": 1, **content, "language": "en"})
        before = await _live_language(db_session, post_id)
        published = await _publish(client, post_id, 2)

    assert saved.status_code == 200, saved.text
    assert saved.json()["hasUnpublishedChanges"] is True
    assert before == "zh"
    assert published.status_code == 200, published.text
    body = published.json()
    assert (body["language"], body["version"], body["hasUnpublishedChanges"]) == ("en", 3, False)
    assert _time(body["publicUpdatedAt"]) == _T0
    assert await _live_language(db_session, post_id) == "en"


@pytest.fixture
def media_app(postgres_url: str) -> Iterator[FastAPI]:
    """The app with an image bucket, moto's."""
    with mock_aws():
        yield build_app(
            postgres_url, media_bucket=BUCKET, s3_endpoint_url=ENDPOINT, open_writing=True
        )


async def test_发布只能引用自己的图片__引用别人未公开的图片(
    postgres_url: str, db_session: AsyncSession, media_app: FastAPI
) -> None:
    await add_writer(db_session, WRITER)
    await add_writer(db_session, WRITER_B)
    async with (
        admin_client(postgres_url, sub=WRITER, app=media_app) as writer,
        same_app_client(media_app, sub=WRITER_B) as other,
        same_app_client(media_app, sub=None) as reader,
    ):
        _, name = await _upload(writer)
        post = await _Post(other).create(_body(name))
        refused = await post.send("submit")
        image = await reader.get(f"/api/v1/media/{name}")
        public = await reader.get(f"{_PUBLIC}/{post.content['slug']}")

    assert refused.status_code == 400, refused.text
    assert _errors(refused)[0] == ("bodyMarkdown", "missing_image")
    assert image.status_code == 404, image.text
    assert public.status_code == 404, public.text


async def _make_public(app: FastAPI, post: _Post, sub: str) -> None:
    if sub == AUTHOR:
        await post.publish()
    else:
        await publish_as_owner_approved(app, post.author, post.id)
        post.version += 1


@pytest.mark.parametrize("sub", [AUTHOR, WRITER], ids=["owner", "writer"])
async def test_发布只能引用自己的图片__引用自己的图片(
    postgres_url: str, db_session: AsyncSession, media_app: FastAPI, sub: str
) -> None:
    await add_writer(db_session, WRITER)
    await make_profile(db_session, "jia", "甲", user_id=WRITER)
    async with (
        admin_client(postgres_url, sub=sub, app=media_app) as writer,
        same_app_client(media_app, sub=None) as reader,
    ):
        _, name = await _upload(writer)
        post = await _Post(writer).create(_body(name))
        await _make_public(media_app, post, sub)
        image = await reader.get(f"/api/v1/media/{name}")

    assert image.status_code == 200, image.text
    assert image.content == png(20, 10)


@pytest.mark.parametrize("spelling", ["full_address", "no_size"])
@pytest.mark.parametrize(
    ("victim", "other"),
    [(AUTHOR, WRITER_B), (WRITER_B, AUTHOR)],
    ids=["owners_image", "writers_image"],
)
async def test_只有已发布文章的图片对外__别人的文章提到我的图片地址(
    postgres_url: str,
    db_session: AsyncSession,
    media_app: FastAPI,
    victim: str,
    other: str,
    spelling: str,
) -> None:
    await add_writer(db_session, WRITER_B)
    await make_profile(db_session, "jia", "甲", user_id=WRITER)
    await make_profile(db_session, "yi", "乙", user_id=WRITER_B)
    async with (
        admin_client(postgres_url, sub=victim, app=media_app) as owning,
        same_app_client(media_app, sub=other) as mentioning,
        same_app_client(media_app, sub=None) as reader,
    ):
        media_id, name = await _upload(owning)
        used = await _Post(owning).create(_body(name))
        await _make_public(media_app, used, victim)
        await used.unpublish()
        mention = {
            "full_address": f"{SITE}/media/{name}",
            "no_size": f"/media/{media_id.hex}",
        }[spelling]
        body = f"见 ![树]({mention})"
        if other == AUTHOR:
            # neither spelling is taken for a picture of the post, so it can be published
            post = await _Post(mentioning).create(body)
            await post.publish()
        else:
            # a submission would be refused, so the public post is written directly
            await make_post(db_session, "mention", published_at=_T0, body=body, user_id=other)
        image = await reader.get(f"/api/v1/media/{name}")

    assert image.status_code == 404, image.text


@pytest.mark.parametrize("state", ["草稿", "改过的已发布文章", "下线文章"])
async def test_发布与更新__站长以外的作者直接发布(
    postgres_url: str, db_session: AsyncSession, state: str
) -> None:
    await add_writer(db_session, WRITER)
    if state == "草稿":
        post_id = await _draft(db_session, user_id=WRITER)
    else:
        status = "published" if state == "改过的已发布文章" else "unpublished"
        post_id = await _published(db_session, "hello", status=status, title="改过")
        for row in (
            await db_session.get_one(Post, post_id),
            await db_session.get_one(PostWorkingCopy, post_id),
        ):
            row.user_id = WRITER
        await db_session.commit()

    async with admin_client(postgres_url, sub=WRITER, open_writing=True) as writer:
        before = await writer.get(f"{_POSTS}/{post_id}")
        seen_before = await writer.get(f"{_PUBLIC}/hello")
        refused = await _publish(writer, post_id, 1)
        after = await writer.get(f"{_POSTS}/{post_id}")
        seen_after = await writer.get(f"{_PUBLIC}/hello")

    _assert_problem(refused, 403, "review_required")
    assert before.status_code == 200, before.text
    assert after.json() == before.json()
    assert seen_before.status_code == (200 if state == "改过的已发布文章" else 404)
    assert (seen_after.status_code, seen_after.content) == (
        seen_before.status_code,
        seen_before.content,
    )


async def test_发布与更新__站长以外的作者直接发布_答复不透露文章的情况(
    postgres_url: str, db_session: AsyncSession
) -> None:
    await add_writer(db_session, WRITER)
    mine = await _draft(db_session, user_id=WRITER)
    unfinished = await _draft(db_session, user_id=WRITER, title="", slug="unfinished")
    owners = await _draft(db_session, slug="owners")

    async with admin_client(postgres_url, sub=WRITER, open_writing=True) as writer:
        answers = [
            await _publish(writer, post_id, version)
            for post_id, version in (
                (mine, 1),
                (mine, 9),
                (unfinished, 1),
                (owners, 1),
                (uuid.uuid4(), 1),
            )
        ]

    _assert_problem(answers[0], 403, "review_required")
    assert {(answer.status_code, answer.content) for answer in answers} == {
        (403, answers[0].content)
    }


async def test_发布与更新__站长一天发布不限篇数且用数据库时钟(
    postgres_url: str, db_session: AsyncSession
) -> None:
    noon = datetime(2026, 3, 1, 4, 0, tzinfo=UTC)
    for n in range(5):
        post = await make_post(db_session, f"today-{n}", published_at=noon)
        db_session.add(PostWorkingCopy(id=post.id, **(_CONTENT | {"slug": f"today-{n}"})))
    await db_session.commit()
    post_id = await _draft(db_session, slug="sixth")
    app = build_app(postgres_url)
    app.state.clock = lambda: noon

    async with admin_client(postgres_url, app=app) as owner:
        published = await _publish(owner, post_id, 1)

    assert published.status_code == 200, published.text
    assert datetime.now(UTC) - _time(published.json()["publishedAt"]) < timedelta(minutes=5)

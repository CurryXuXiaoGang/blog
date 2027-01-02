from __future__ import annotations

from datetime import UTC, datetime
from typing import Any

import pytest
from sqlalchemy import delete, func, select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.content.models import Post, PostSlug, PostStatus
from app.core.db.ownership import owned_by
from app.core.writers import AuthorAccount, find_writer

_T1 = datetime(2026, 1, 1, 8, 0, tzinfo=UTC)
_T2 = datetime(2026, 2, 1, 8, 0, tzinfo=UTC)


def _post(**overrides: Any) -> Post:
    values: dict[str, Any] = {
        "title": "标题",
        "summary": "摘要",
        "body_markdown": "正文",
        "status": PostStatus.PUBLISHED,
        "published_at": _T1,
    }
    return Post(**(values | overrides))


async def _rejected(session: AsyncSession, *rows: Post | PostSlug) -> None:
    session.add_all(rows)
    with pytest.raises(IntegrityError):
        await session.commit()
    await session.rollback()


async def _slugs(session: AsyncSession) -> dict[str, bool]:
    result = await session.execute(select(PostSlug.slug, PostSlug.is_current))
    return {row.slug: row.is_current for row in result}


async def test_文章内容与状态__写入一篇完整的已发布文章(db_session: AsyncSession) -> None:
    post = _post()
    db_session.add(post)
    await db_session.commit()
    await db_session.refresh(post)

    assert post.status == "published"
    assert post.published_at == _T1
    assert post.created_at is not None
    assert post.updated_at is not None


async def test_文章内容与状态__不合法的状态或缺失字段被拒绝(db_session: AsyncSession) -> None:
    for overrides in (
        {"status": "hidden"},
        {"title": ""},
        {"summary": ""},
        {"published_at": None},
        {"status": PostStatus.UNPUBLISHED, "published_at": None},
    ):
        await _rejected(db_session, _post(**overrides))

    assert await db_session.scalar(select(func.count()).select_from(Post)) == 0


async def test_文章别名唯一且不复用__换过slug后保留旧值(db_session: AsyncSession) -> None:
    post = _post()
    db_session.add(post)
    await db_session.flush()
    old = PostSlug(slug="old-name", post_id=post.id, is_current=True)
    db_session.add(old)
    await db_session.commit()
    await db_session.refresh(post)
    post_id = post.id

    # 一篇文章同时只能有一个当前 slug
    await _rejected(db_session, PostSlug(slug="second", post_id=post_id, is_current=True))

    await db_session.refresh(old)
    old.is_current = False
    await db_session.flush()
    db_session.add(PostSlug(slug="new-name", post_id=post_id, is_current=True))
    await db_session.commit()

    assert await _slugs(db_session) == {"old-name": False, "new-name": True}


async def test_文章别名唯一且不复用__别的文章不能占用用过的slug(db_session: AsyncSession) -> None:
    gone_post = _post(status=PostStatus.UNPUBLISHED)
    other_post = _post()
    db_session.add_all([gone_post, other_post])
    await db_session.flush()
    gone_id, other_id = gone_post.id, other_post.id
    db_session.add_all(
        [
            PostSlug(slug="gone", post_id=gone_id, is_current=True),
            PostSlug(slug="older", post_id=gone_id, is_current=False),
        ]
    )
    await db_session.commit()

    for slug in ("gone", "older"):
        await _rejected(db_session, PostSlug(slug=slug, post_id=other_id, is_current=False))

    # 删除、改名、改挂到别的文章同样会让用过的 slug 被复用
    for statement in (
        delete(PostSlug).where(PostSlug.slug == "older"),
        update(PostSlug).where(PostSlug.slug == "older").values(slug="renamed"),
        update(PostSlug).where(PostSlug.slug == "older").values(post_id=other_id),
    ):
        with pytest.raises(IntegrityError):
            await db_session.execute(statement)
        await db_session.rollback()

    result = await db_session.execute(select(PostSlug.slug, PostSlug.post_id))
    assert {(row.slug, row.post_id) for row in result} == {("gone", gone_id), ("older", gone_id)}


async def test_文章别名唯一且不复用__格式不合法被拒绝(db_session: AsyncSession) -> None:
    post = _post()
    db_session.add(post)
    await db_session.commit()
    await db_session.refresh(post)
    post_id = post.id

    for slug in ("Hello", "a_b", "a b", "a" * 101, ""):
        await _rejected(db_session, PostSlug(slug=slug, post_id=post_id, is_current=False))

    db_session.add(PostSlug(slug="a" * 100, post_id=post_id, is_current=True))
    await db_session.commit()
    assert await _slugs(db_session) == {"a" * 100: True}


async def test_发布时间不可改__修改正文只更新更新时间(db_session: AsyncSession) -> None:
    post = _post(created_at=_T1, updated_at=_T1)
    db_session.add(post)
    await db_session.commit()
    await db_session.refresh(post)

    post.body_markdown = "改过的正文"
    await db_session.commit()
    await db_session.refresh(post)

    assert post.body_markdown == "改过的正文"
    assert post.published_at == _T1
    assert post.updated_at > _T1


async def test_发布时间不可改__改动首次发布时间被拒绝(db_session: AsyncSession) -> None:
    post = _post(status=PostStatus.UNPUBLISHED)
    db_session.add(post)
    await db_session.commit()
    await db_session.refresh(post)
    post_id = post.id

    for values in (
        {"published_at": _T2},
        {"published_at": None},
        # 同时改成草稿可以绕过非草稿必须有发布时间的约束，仍须被拒绝
        {"published_at": None, "status": PostStatus.DRAFT},
    ):
        with pytest.raises(IntegrityError):
            await db_session.execute(update(Post).where(Post.id == post_id).values(**values))
        await db_session.rollback()

    stored = await db_session.scalar(select(Post.published_at).where(Post.id == post_id))
    assert stored == _T1


async def test_写作接口只对作者开放__名单里只有列出的账号(db_session: AsyncSession) -> None:
    db_session.add(AuthorAccount(user_id="writer-a"))
    await db_session.commit()

    assert (await find_writer(db_session, "writer-a")).listed
    assert not (await find_writer(db_session, "writer-b")).listed


async def test_写作接口只对作者开放__按归属筛选_站长是空值(db_session: AsyncSession) -> None:
    db_session.add_all(
        [
            _post(title="站长的"),
            _post(title="甲的", user_id="writer-a"),
            _post(title="乙的", user_id="writer-b"),
        ]
    )
    await db_session.commit()

    for owner_id, titles in ((None, ["站长的"]), ("writer-a", ["甲的"])):
        query = select(Post.title).where(owned_by(Post.user_id, owner_id))
        assert list(await db_session.scalars(query)) == titles

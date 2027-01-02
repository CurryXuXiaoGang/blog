"""The small picture that the post list names for each post.

Real PostgreSQL; the bucket is moto's, behind an endpoint that does not resolve (design D26).
"""

from __future__ import annotations

import uuid
from datetime import UTC, datetime, timedelta
from typing import Any

import httpx
from fastapi import FastAPI
from sqlalchemy import event
from sqlalchemy.ext.asyncio import AsyncSession

from app.content.media.models import Media
from app.core.writers import KEPT_OWNER
from tests.image_samples import png
from tests.integration.admin_client import (
    SITE,
    WRITER,
    WRITER_B,
    add_writer,
    admin_client,
    open_writing_in,
    publish_as_owner_approved,
    same_app_client,
)
from tests.integration.posts_factory import make_post, make_profile
from tests.integration.test_media_serving import (
    _ADMIN_MEDIA,
    _NOW,
    _PUBLIC,
    _body,
    _Post,
    _upload,
    app,
    author,
    bucket,
    reader,
)

__all__ = ["app", "author", "bucket", "reader"]  # fixtures

_URL = "/api/v1/posts"
_T = datetime(2024, 5, 1, tzinfo=UTC)


async def _media(
    session: AsyncSession,
    *,
    user_id: str | None = None,
    ext: str = "png",
    width: int = 20,
    height: int = 10,
    deleted: bool = False,
) -> Media:
    media = Media(
        id=uuid.uuid4(),
        ext=ext,
        width=width,
        height=height,
        size_bytes=100,
        user_id=user_id,
        deleted_at=_NOW if deleted else None,
    )
    session.add(media)
    await session.commit()
    return media


def _name(media: Media) -> str:
    return f"{media.id.hex}-{media.width}x{media.height}.{media.ext}"


def _thumbnail(media_id: uuid.UUID) -> str:
    return f"{SITE}/media/{media_id.hex}-thumb.jpg"


async def _covers(reader: httpx.AsyncClient, **params: Any) -> dict[str, str | None]:
    response = await reader.get(_URL, params=params)
    assert response.status_code == 200, response.text
    return {item["slug"]: item["coverImageUrl"] for item in response.json()["items"]}


async def test_列表里的小图__选第一张合格的(
    reader: httpx.AsyncClient, db_session: AsyncSession
) -> None:
    coded, gone = await _media(db_session), await _media(db_session, deleted=True)
    first, second = await _media(db_session), await _media(db_session)
    body = (
        f"```\n![](/media/{_name(coded)})\n```\n\n![](https://example.com/media/{_name(first)})\n\n"
        + _body(_name(gone), _name(first), _name(second))
    )
    await make_post(db_session, "mine", published_at=_T, body=body)

    covers = await _covers(reader)

    assert covers == {"mine": _thumbnail(first.id)}
    assert str(covers["mine"]).startswith("https://blog.curryxu.com/media/")


async def test_列表里的小图__没有合格的(
    reader: httpx.AsyncClient, db_session: AsyncSession
) -> None:
    theirs = await _media(db_session, user_id=WRITER)
    owners = await _media(db_session)
    for slug, user_id, body in (
        ("external", WRITER, "![](https://example.com/a.png)"),
        ("borrowed", WRITER_B, _body(_name(theirs))),
        ("borrowed-from-owner", WRITER, _body(_name(owners))),
        ("owner-borrows", None, _body(_name(theirs))),
    ):
        await make_post(db_session, slug, published_at=_T, body=body, user_id=user_id)

    assert set((await _covers(reader)).values()) == {None}


async def test_列表里的小图__各人用各人的图(
    reader: httpx.AsyncClient, db_session: AsyncSession
) -> None:
    expected = {}
    for days, (slug, user_id) in enumerate(
        (("owner", None), ("jia", WRITER), ("yi", WRITER_B), ("left", KEPT_OWNER))
    ):
        media = await _media(db_session, user_id=user_id)
        await make_post(
            db_session,
            slug,
            published_at=_T + timedelta(days=days),
            body=_body(_name(media)),
            user_id=user_id,
        )
        expected[slug] = _thumbnail(media.id)

    assert await _covers(reader) == expected


async def test_列表里的小图__同一页提到同一张图只有图的主人有(
    reader: httpx.AsyncClient, db_session: AsyncSession
) -> None:
    theirs, owners = await _media(db_session, user_id=WRITER), await _media(db_session)
    for days, (slug, user_id, media) in enumerate(
        (
            ("yi-borrows", WRITER_B, theirs),
            ("jia", WRITER, theirs),
            ("owner-borrows", None, theirs),
            ("jia-borrows", WRITER, owners),
            ("owner", None, owners),
        )
    ):
        await make_post(
            db_session,
            slug,
            published_at=_T + timedelta(days=days),
            body=_body(_name(media)),
            user_id=user_id,
        )

    assert await _covers(reader) == {
        "yi-borrows": None,
        "jia": _thumbnail(theirs.id),
        "owner-borrows": None,
        "jia-borrows": None,
        "owner": _thumbnail(owners.id),
    }


async def test_列表里的小图__超过像素上限或地址与图不符的跳过(
    reader: httpx.AsyncClient, db_session: AsyncSession
) -> None:
    huge = await _media(db_session, width=4000, height=2001)
    largest = await _media(db_session, width=4000, height=2000)
    resized = await _media(db_session)
    body = _body(_name(huge), f"{resized.id.hex}-21x10.png", _name(largest))
    await make_post(db_session, "mine", published_at=_T, body=body)

    assert await _covers(reader) == {"mine": _thumbnail(largest.id)}


async def test_列表里的小图__没更新的改动(
    author: httpx.AsyncClient, reader: httpx.AsyncClient
) -> None:
    media_id, name = await _upload(author)
    post = await _Post(author).create("正文")
    await post.publish()
    slug = post.content["slug"]

    await post.save(_body(name))
    assert await _covers(reader) == {slug: None}

    # 「更新」 takes effect on the next request
    await post.publish()
    assert await _covers(reader) == {slug: _thumbnail(media_id)}


async def test_列表里的小图__等待审核的改动里的图(
    app: FastAPI, postgres_url: str, db_session: AsyncSession
) -> None:
    open_writing_in(app)
    await add_writer(db_session, WRITER)
    await make_profile(db_session, "jia", "甲", user_id=WRITER)
    async with (
        admin_client(postgres_url, app=app, sub=WRITER) as writer,
        same_app_client(app, sub=None) as anonymous,
    ):
        media_id = uuid.uuid4()
        uploaded = await writer.put(f"{_ADMIN_MEDIA}/{media_id}", content=png(20, 10))
        assert uploaded.status_code == 201, uploaded.text
        name = uploaded.json()["url"].removeprefix("/media/")
        post = await _Post(writer).create("正文")
        await publish_as_owner_approved(app, writer, post.id)
        post.version = (await writer.get(f"/api/v1/admin/posts/{post.id}")).json()["version"]
        await post.save(_body(name))
        sent = await post.send("submit")
        assert sent.status_code == 200, sent.text
        slug = post.content["slug"]
        thumbnail = f"{_PUBLIC}/{media_id.hex}-thumb.jpg"

        assert await _covers(anonymous) == {slug: None}
        assert (await anonymous.get(thumbnail)).status_code == 404


async def test_公开文章列表接口__带图时图片表只查一次(
    app: FastAPI, reader: httpx.AsyncClient, db_session: AsyncSession
) -> None:
    async def add(first: int, last: int) -> None:
        for n in range(first, last + 1):
            media = await _media(db_session)
            await make_post(
                db_session, f"p{n}", published_at=_T + timedelta(days=n), body=_body(_name(media))
            )

    statements: list[str] = []
    engine = app.state.session_factory.kw["bind"].sync_engine
    event.listen(engine, "before_cursor_execute", lambda _c, _cur, sql, *_: statements.append(sql))

    async def asked(expected: int) -> tuple[int, int]:
        """The number of statements, and of those that read the images."""
        statements.clear()
        covers = await _covers(reader, page_size=50)
        assert len([url for url in covers.values() if url]) == expected
        return len(statements), sum("FROM media" in sql for sql in statements)

    await make_post(db_session, "plain", published_at=_T, body="正文")
    assert (await asked(0))[1] == 0
    await add(1, 10)
    ten = await asked(10)
    await add(11, 49)
    fifty = await asked(49)

    assert ten == fifty
    assert ten[1] == 1


async def test_列表里的小图__太大的图片换下一张(
    reader: httpx.AsyncClient, db_session: AsyncSession
) -> None:
    tall = await _media(db_session, ext="webp", width=1600, height=2501)
    ordinary = await _media(db_session)
    alone = await _media(db_session, user_id=WRITER, ext="webp", width=1600, height=2501)
    await make_post(db_session, "jia", published_at=_T, body=_body(_name(tall), _name(ordinary)))
    await make_post(db_session, "yi", published_at=_T, body=_body(_name(alone)), user_id=WRITER)

    assert await _covers(reader) == {"jia": _thumbnail(ordinary.id), "yi": None}

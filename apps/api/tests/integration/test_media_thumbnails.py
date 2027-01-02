"""The public address of the small pictures: who may read them, what they cost, and that making
them holds up nothing else.

Real PostgreSQL; the bucket is moto's, behind an endpoint that does not resolve (design D26).
"""

from __future__ import annotations

import asyncio
import logging
import threading
import uuid
from collections.abc import Callable, Iterator
from io import BytesIO
from typing import Any

import httpx
import pytest
from fastapi import FastAPI
from PIL import Image, ImageFile
from sqlalchemy import update
from sqlalchemy.ext.asyncio import AsyncSession

from app.content.media import thumbnails
from app.content.media.models import Media
from app.content.media.thumbnails import Thumbnails
from app.core.quota import ByteBudget, DailyByteCounter
from app.core.storage import StorageUnavailable
from tests.image_samples import png, png_chunk
from tests.integration.admin_client import token
from tests.integration.test_media_in_flight import _connections, _stalled, _until, port
from tests.integration.test_media_serving import (
    _ADMIN_MEDIA,
    _NOW,
    _PUBLIC,
    BUCKET,
    _assert_not_found,
    _body,
    _mark_deleted,
    _Post,
    app,
    author,
    bucket,
    reader,
    reads,
)

__all__ = ["app", "author", "bucket", "port", "reader", "reads"]  # fixtures

_LIMIT = 60 * 1024


def _encoded(image: Image.Image, kind: str, **options: Any) -> bytes:
    out = BytesIO()
    image.save(out, kind, **options)
    return out.getvalue()


def _samples() -> list[bytes]:
    frames = [Image.new("RGB", (500, 400), colour) for colour in ("red", "blue")]
    clear = Image.new("RGBA", (600, 400), (0, 0, 255, 128))
    return [
        _encoded(Image.linear_gradient("L").resize((1600, 1200)).convert("RGB"), "PNG"),
        _encoded(Image.new("RGB", (600, 2400), "green"), "JPEG"),
        _encoded(frames[0], "GIF", save_all=True, append_images=frames[1:]),
        _encoded(clear, "WEBP"),
    ]


def _undecodable() -> bytes:
    """Passes the upload's checks, which do not decode pixels."""
    whole = png(30, 20)
    start = whole.index(b"IDAT") - 4
    end = whole.index(b"IEND") - 4
    return whole[:start] + png_chunk(b"IDAT", b"not compressed pixels") + whole[end:]


def _thumb(media_id: uuid.UUID) -> str:
    return f"{_PUBLIC}/{media_id.hex}-thumb.jpg"


async def _stored(author: httpx.AsyncClient, data: bytes) -> tuple[uuid.UUID, str]:
    media_id = uuid.uuid4()
    response = await author.put(f"{_ADMIN_MEDIA}/{media_id}", content=data)
    assert response.status_code == 201, response.text
    return media_id, response.json()["url"].removeprefix("/media/")


async def _published(
    author: httpx.AsyncClient, *files: bytes
) -> tuple[list[uuid.UUID], list[str], _Post]:
    """One published post that shows all of the images."""
    stored = [await _stored(author, data) for data in files]
    names = [name for _, name in stored]
    post = await _Post(author).create(_body(*names))
    await post.publish()
    return [media_id for media_id, _ in stored], names, post


class _Renderer:
    """Counts the pictures being made; `release` cleared holds them in their thread."""

    def __init__(self, real: Callable[[bytes], bytes]) -> None:
        self._real = real
        self._lock = threading.Lock()
        self.release = threading.Event()
        self.release.set()
        self.started = 0
        self.running = 0
        self.most = 0

    def __call__(self, data: bytes) -> bytes:
        with self._lock:
            self.started += 1
            self.running += 1
            self.most = max(self.most, self.running)
        try:
            self.release.wait(20)
            return self._real(data)
        finally:
            with self._lock:
                self.running -= 1


@pytest.fixture
def renderer(monkeypatch: pytest.MonkeyPatch) -> Iterator[_Renderer]:
    counted = _Renderer(thumbnails.render_thumbnail)
    monkeypatch.setattr(thumbnails, "render_thumbnail", counted)
    yield counted
    counted.release.set()


async def test_小图地址__读取(author: httpx.AsyncClient, reader: httpx.AsyncClient) -> None:
    ids, _, _ = await _published(author, *_samples())

    for media_id in ids:
        response = await reader.get(_thumb(media_id))

        assert response.status_code == 200, response.text
        assert response.headers["content-type"] == "image/jpeg"
        assert Image.open(BytesIO(response.content)).size == (360, 240)
        assert len(response.content) <= _LIMIT
        assert response.headers["cache-control"] == "no-cache"
        assert response.headers["x-content-type-options"] == "nosniff"
        assert response.headers["etag"] == f'"{media_id.hex}-thumb"'
        assert "set-cookie" not in response.headers

        again = await reader.get(
            _thumb(media_id), headers={"If-None-Match": response.headers["etag"]}
        )

        assert (again.status_code, again.content) == (304, b"")
        assert again.headers["etag"] == response.headers["etag"]
        assert again.headers["cache-control"] == "no-cache"
        assert again.headers["x-content-type-options"] == "nosniff"


@pytest.mark.parametrize("gone", ["下线", "删除"])
async def test_小图地址__下线与删除(
    author: httpx.AsyncClient, reader: httpx.AsyncClient, db_session: AsyncSession, gone: str
) -> None:
    (media_id,), _, post = await _published(author, png(20, 10))
    first = await reader.get(_thumb(media_id))
    assert first.status_code == 200, first.text

    if gone == "下线":
        await post.unpublish()
    else:
        await _mark_deleted(db_session, media_id, _NOW)

    # kept in memory by now, and the reader holds its tag: neither may answer
    _assert_not_found(await reader.get(_thumb(media_id)))
    _assert_not_found(
        await reader.get(_thumb(media_id), headers={"If-None-Match": first.headers["etag"]})
    )


async def test_小图地址__草稿里的图(
    author: httpx.AsyncClient,
    reader: httpx.AsyncClient,
    renderer: _Renderer,
    reads: list[str],
) -> None:
    media_id, name = await _stored(author, png(20, 10))
    await _Post(author).create(_body(name))
    tag = {"If-None-Match": f'"{media_id.hex}-thumb"'}

    for headers in ({}, {"Cookie": f"cx_access={token()}"}, tag):
        _assert_not_found(await reader.get(_thumb(media_id), headers=headers))

    assert (renderer.started, reads) == (0, [])


@pytest.mark.parametrize(
    "altered",
    [
        "{upper}-thumb.jpg",
        "{uuid}-thumb.jpg",
        "x{hex}-thumb.jpg",
        "{hex}-20x10-thumb.jpg",
        "{other}-thumb.jpg",
    ],
)
async def test_小图地址__读取_别的写法404(
    author: httpx.AsyncClient, reader: httpx.AsyncClient, altered: str
) -> None:
    (media_id,), _, _ = await _published(author, png(20, 10))
    assert (await reader.get(_thumb(media_id))).status_code == 200

    name = altered.format(
        hex=media_id.hex, upper=media_id.hex.upper(), uuid=media_id, other=uuid.uuid4().hex
    )

    _assert_not_found(await reader.get(f"{_PUBLIC}/{name}"))


async def test_小图地址__超过800万像素404(
    author: httpx.AsyncClient,
    reader: httpx.AsyncClient,
    db_session: AsyncSession,
    reads: list[str],
) -> None:
    (media_id,), _, _ = await _published(author, png(20, 10))
    await db_session.execute(
        update(Media).where(Media.id == media_id).values(width=4000, height=2100)
    )
    await db_session.commit()

    _assert_not_found(await reader.get(_thumb(media_id)))
    assert reads == []


async def test_小图地址__太大的图片不做小图(
    author: httpx.AsyncClient,
    reader: httpx.AsyncClient,
    renderer: _Renderer,
    reads: list[str],
) -> None:
    ids, names, _ = await _published(
        author,
        _encoded(Image.new("RGB", (1600, 2500)), "WEBP"),
        _encoded(Image.new("RGB", (1600, 2501)), "WEBP"),
        _encoded(Image.new("RGB", (1600, 5000)), "PNG"),
    )
    reads.clear()

    small = [await reader.get(_thumb(media_id)) for media_id in ids]

    assert [response.status_code for response in small] == [200, 404, 200]
    _assert_not_found(small[1])
    assert reads == [f"media/{ids[0].hex}.webp", f"media/{ids[2].hex}.png"]
    assert renderer.started == 2
    for name in names:
        assert (await reader.get(f"{_PUBLIC}/{name}")).status_code == 200


async def test_小图地址__太大的图片不做小图_按实际内容判断(
    author: httpx.AsyncClient,
    reader: httpx.AsyncClient,
    bucket: Any,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    (media_id,), _, _ = await _published(author, png(20, 10))
    other = _encoded(Image.new("RGB", (1600, 2501)), "WEBP")
    bucket.put_object(Bucket=BUCKET, Key=f"media/{media_id.hex}.png", Body=other)
    decoded: list[object] = []
    monkeypatch.setattr(ImageFile.ImageFile, "load", lambda image: decoded.append(image))

    _assert_not_found(await reader.get(_thumb(media_id)))

    assert decoded == []


def _assert_used_up(response: httpx.Response) -> None:
    assert response.status_code == 429, response.text
    assert response.headers["cache-control"] == "no-store"
    assert "etag" not in response.headers


async def test_小图地址__小图只按自己的大小计流量(
    app: FastAPI,
    author: httpx.AsyncClient,
    reader: httpx.AsyncClient,
    db_session: AsyncSession,
    bucket: Any,
    renderer: _Renderer,
    reads: list[str],
) -> None:
    (media_id,), (name,), _ = await _published(author, png(20, 10))
    large = _encoded(Image.effect_noise((1000, 1000), 100).convert("RGB"), "PNG")
    bucket.put_object(Bucket=BUCKET, Key=f"media/{media_id.hex}.png", Body=large)
    await db_session.execute(
        update(Media).where(Media.id == media_id).values(size_bytes=len(large))
    )
    await db_session.commit()
    limit = 10 * 1024**2
    traffic = app.state.reader_traffic = DailyByteCounter(limit)

    first = await reader.get(_thumb(media_id))

    assert first.status_code == 200, first.text
    size = len(first.content)
    assert size <= _LIMIT < len(large)
    assert traffic.fits(limit - size, _NOW)
    assert not traffic.fits(limit - size + 1, _NOW)

    # room for exactly one more of the kept one, whose size is known
    assert traffic.allow(limit - 2 * size, _NOW)
    assert (await reader.get(_thumb(media_id))).status_code == 200
    _assert_used_up(await reader.get(_thumb(media_id)))
    _assert_used_up(await reader.get(f"{_PUBLIC}/{name}"))

    # not kept any more: nothing is read or made only to be refused
    app.state.thumbnails = Thumbnails()
    reads.clear()
    _assert_used_up(await reader.get(_thumb(media_id)))
    assert (renderer.started, reads) == (1, [])


async def test_生成小图不拖垮站点__一起打开很多张(
    author: httpx.AsyncClient, reader: httpx.AsyncClient, renderer: _Renderer
) -> None:
    ids, _, _ = await _published(author, *(png(20 + n, 10) for n in range(10)))
    renderer.release.clear()

    many = asyncio.gather(*(reader.get(_thumb(media_id)) for media_id in ids))
    await _until(lambda: renderer.started == 1)
    async with asyncio.timeout(5):
        posts = await reader.get("/api/v1/posts")
    assert posts.status_code == 200
    renderer.release.set()

    assert [response.status_code for response in await many] == [200] * 10
    assert (renderer.started, renderer.most) == (10, 1)
    again = await asyncio.gather(*(reader.get(_thumb(media_id)) for media_id in ids))
    assert [response.status_code for response in again] == [200] * 10
    assert renderer.started == 10


async def test_生成小图不拖垮站点__解不开的图片(
    author: httpx.AsyncClient,
    reader: httpx.AsyncClient,
    reads: list[str],
    caplog: pytest.LogCaptureFixture,
) -> None:
    (bad, good), _, _ = await _published(author, _undecodable(), png(20, 10))
    caplog.clear()

    _assert_not_found(await reader.get(_thumb(bad)))
    assert (await reader.get(_thumb(good))).status_code == 200
    read = len(reads)
    _assert_not_found(await reader.get(_thumb(bad)))

    assert len(reads) == read
    warnings = [r.getMessage() for r in caplog.records if r.levelno == logging.WARNING]
    assert warnings == [f"thumbnail not made: {bad.hex}"]
    assert all(r.levelno < logging.ERROR for r in caplog.records)


async def test_生成小图不拖垮站点__桶不可用是503(
    app: FastAPI,
    author: httpx.AsyncClient,
    reader: httpx.AsyncClient,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    (media_id,), _, _ = await _published(author, png(20, 10))
    budget = app.state.reader_memory
    real = app.state.storage.get

    async def unavailable(key: str) -> bytes | None:
        raise StorageUnavailable

    monkeypatch.setattr(app.state.storage, "get", unavailable)
    response = await reader.get(_thumb(media_id))

    assert response.status_code == 503, response.text
    assert response.json()["code"] == "storage_unavailable"
    assert budget.used == 0

    # not remembered as undecodable
    monkeypatch.setattr(app.state.storage, "get", real)
    assert (await reader.get(_thumb(media_id))).status_code == 200


async def test_生成小图不拖垮站点__排队超时503且不缓存(
    app: FastAPI,
    author: httpx.AsyncClient,
    reader: httpx.AsyncClient,
    renderer: _Renderer,
) -> None:
    (one, two), _, _ = await _published(author, png(20, 10), png(30, 10))
    app.state.thumbnails = Thumbnails(wait_seconds=0.2)
    renderer.release.clear()
    first = asyncio.create_task(reader.get(_thumb(one)))
    await _until(lambda: renderer.started == 1)

    late = await reader.get(_thumb(two))
    renderer.release.set()

    assert late.status_code == 503, late.text
    assert late.headers["cache-control"] == "no-store"
    assert (await first).status_code == 200


async def test_生成小图不拖垮站点__排队的请求不占连接和内存_取消后不放行第二张(
    app: FastAPI,
    author: httpx.AsyncClient,
    reader: httpx.AsyncClient,
    renderer: _Renderer,
) -> None:
    (one, two), _, _ = await _published(author, png(20, 10), png(30, 10))
    budget = app.state.reader_memory = ByteBudget(1024**2, wait_seconds=5)
    renderer.release.clear()
    generating = asyncio.create_task(reader.get(_thumb(one)))
    await _until(lambda: renderer.started == 1)
    held = budget.used
    assert held > 0

    queued = [asyncio.create_task(reader.get(_thumb(two))) for _ in range(20)]
    await asyncio.sleep(0.5)

    assert (_connections(app), budget.used) == (0, held)
    assert not any(task.done() for task in queued)
    for task in (generating, *queued):
        task.cancel()
    await asyncio.gather(generating, *queued, return_exceptions=True)
    after = asyncio.create_task(reader.get(_thumb(two)))
    await asyncio.sleep(0.3)
    # the thread of the one who left is still at work, so the turn is still taken
    assert (renderer.started, after.done()) == (1, False)
    renderer.release.set()

    assert (await after).status_code == 200
    assert (await reader.get(_thumb(one))).status_code == 200
    assert (renderer.started, renderer.most) == (2, 1)
    assert (_connections(app), budget.used) == (0, 0)


async def test_生成小图不拖垮站点__读者中途断开(
    app: FastAPI,
    author: httpx.AsyncClient,
    reader: httpx.AsyncClient,
    renderer: _Renderer,
    port: int,
) -> None:
    ids, _, _ = await _published(author, png(20, 10), png(30, 10), png(40, 10))
    budget = app.state.reader_memory
    renderer.release.clear()
    clients = [await _stalled(port, _thumb(media_id)) for _ in range(5) for media_id in ids]
    await _until(lambda: renderer.started == 1)

    for client in clients:
        client.close()
    async with asyncio.timeout(5):
        posts = await reader.get("/api/v1/posts")
    renderer.release.set()

    assert posts.status_code == 200
    for media_id in ids:
        assert (await reader.get(_thumb(media_id))).status_code == 200
    await _until(lambda: budget.used == 0 and _connections(app) == 0)
    assert (renderer.started, renderer.most) == (3, 1)

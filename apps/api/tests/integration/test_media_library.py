"""The author's image library: listing, deleting and restoring (design D11, D12, D30).

Real PostgreSQL; the bucket is moto's, behind an endpoint that does not resolve (design D26).
"""

from __future__ import annotations

import asyncio
import logging
import uuid
from collections.abc import AsyncIterator, Iterator
from datetime import UTC, datetime, timedelta
from typing import Any

import boto3
import httpx
import pytest
from fastapi import FastAPI
from moto import mock_aws
from sqlalchemy import select, text, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.content.inbox.service import DraftStore
from app.content.media import repositories as media_repositories
from app.content.media.models import Media
from app.core.storage import StorageUnavailable
from tests.image_samples import png
from tests.integration.admin_client import (
    SITE,
    STRANGER,
    WRITER,
    WRITER_B,
    add_writer,
    admin_client,
    build_app,
    open_writing_in,
)
from tests.integration.posts_factory import make_post
from tests.integration.test_agent_drafts import _package
from tests.integration.test_media_serving import _body, _Post

ENDPOINT = "http://s3.invalid"
REGION = "ap-southeast-1"
BUCKET = "curryxu-media-test"
_MEDIA = "/api/v1/admin/media"
_PUBLIC = "/api/v1/media"
_POSTS = "/api/v1/admin/posts"
_DATA = png(20, 10)
_NOW = datetime(2030, 1, 1, 15, 0, tzinfo=UTC)
_GONE = "这张图片已经找不回"


@pytest.fixture
def bucket() -> Iterator[Any]:
    with mock_aws():
        yield boto3.session.Session().client("s3", region_name=REGION, endpoint_url=ENDPOINT)


@pytest.fixture
def app(postgres_url: str, bucket: Any) -> FastAPI:
    app = build_app(postgres_url, media_bucket=BUCKET, s3_endpoint_url=ENDPOINT)
    app.state.clock = lambda: _NOW
    return app


@pytest.fixture
async def author(app: FastAPI, postgres_url: str) -> AsyncIterator[httpx.AsyncClient]:
    async with admin_client(postgres_url, app=app) as client:
        yield client


@pytest.fixture
async def reader(author: httpx.AsyncClient, app: FastAPI) -> AsyncIterator[httpx.AsyncClient]:
    transport = httpx.ASGITransport(app=app, raise_app_exceptions=False)
    async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
        yield client


async def _upload(
    app: FastAPI, author: httpx.AsyncClient, *, at: datetime = _NOW
) -> tuple[uuid.UUID, str]:
    """The id of a new image and its name in the public address."""
    app.state.clock = lambda: at
    media_id = uuid.uuid4()
    response = await author.put(f"{_MEDIA}/{media_id}", content=_DATA)
    app.state.clock = lambda: _NOW
    assert response.status_code == 201, response.text
    return media_id, response.json()["url"].removeprefix("/media/")


async def _published(app: FastAPI, author: httpx.AsyncClient) -> tuple[uuid.UUID, str, _Post]:
    media_id, name = await _upload(app, author)
    post = await _Post(author).create(_body(name))
    await post.publish()
    return media_id, name, post


async def _list(author: httpx.AsyncClient, **params: int) -> dict[str, Any]:
    response = await author.get(_MEDIA, params=params)
    assert response.status_code == 200, response.text
    assert response.headers["cache-control"] == "private, no-store"
    data: dict[str, Any] = response.json()
    return data


async def _item(author: httpx.AsyncClient, media_id: uuid.UUID) -> dict[str, Any]:
    items = (await _list(author))["items"]
    found: dict[str, Any] = next(i for i in items if i["id"] == str(media_id))
    return found


async def _delete(author: httpx.AsyncClient, media_id: uuid.UUID) -> httpx.Response:
    return await author.post(f"{_MEDIA}/{media_id}/delete")


async def _restore(author: httpx.AsyncClient, media_id: uuid.UUID) -> httpx.Response:
    return await author.post(f"{_MEDIA}/{media_id}/restore")


async def _deleted_at(session: AsyncSession, media_id: uuid.UUID) -> datetime | None:
    value = (
        await session.execute(select(Media.deleted_at).where(Media.id == media_id))
    ).scalar_one()
    await session.rollback()
    return value


async def _set_deleted_at(session: AsyncSession, media_id: uuid.UUID, at: datetime) -> None:
    await session.execute(update(Media).where(Media.id == media_id).values(deleted_at=at))
    await session.commit()


def _keys(bucket: Any) -> set[str]:
    return {item["Key"] for item in bucket.list_objects_v2(Bucket=BUCKET).get("Contents", [])}


def _key(media_id: uuid.UUID, prefix: str = "media") -> str:
    return f"{prefix}/{media_id.hex}.png"


async def test_图片页__按上传时间倒序分页(app: FastAPI, author: httpx.AsyncClient) -> None:
    assert await _list(author) == {
        "items": [],
        "page": 1,
        "pageSize": 10,
        "total": 0,
        "usage": {
            "totalBytes": 0,
            "totalLimitBytes": 2 * 1024**3,
            "todayCount": 0,
            "dailyLimit": 50,
        },
    }
    newest, name = await _upload(app, author)
    oldest, _ = await _upload(app, author, at=_NOW - timedelta(days=2))
    middle, _ = await _upload(app, author, at=_NOW - timedelta(days=1))

    first = await _list(author, page=1, page_size=2)
    second = await _list(author, page=2, page_size=2)
    beyond = await _list(author, page=10**18, page_size=2)

    assert [i["id"] for i in first["items"]] == [str(newest), str(middle)]
    assert [i["id"] for i in second["items"]] == [str(oldest)]
    assert (second["page"], second["pageSize"], second["total"]) == (2, 2, 3)
    assert beyond["items"] == []
    assert first["usage"]["totalBytes"] == 3 * len(_DATA)
    assert first["usage"]["todayCount"] == 1
    assert first["items"][0] == {
        "id": str(newest),
        "url": f"/media/{name}",
        "width": 20,
        "height": 10,
        "sizeBytes": len(_DATA),
        "createdAt": "2030-01-01T15:00:00Z",
        "deletedAt": None,
        "alt": "",
        "altLanguage": "zh",
        "posts": [],
    }


async def test_图片页__引用它的文章含草稿工作稿与公开正文published只看公开版本(
    app: FastAPI, author: httpx.AsyncClient, db_session: AsyncSession
) -> None:
    media_id, name = await _upload(app, author)
    other_id, other = await _upload(app, author)
    draft = await _Post(author).create(_body(name))
    # published without it, added to the working copy since
    pending = await _Post(author).create("正文")
    await pending.publish()
    await pending.save(_body(name))
    # public with it, removed from the working copy since: readers still see it
    removed = await _Post(author).create(_body(name))
    await removed.publish()
    await removed.save("正文")
    taken_down = await _Post(author).create(_body(name))
    await taken_down.publish()
    await taken_down.unpublish()
    # no working copy at all, and readers see it
    bare = await make_post(
        db_session, "bare", published_at=_NOW, title="只有公开版", body=_body(name)
    )
    await _Post(author).create(_body(other))

    posts = (await _item(author, media_id))["posts"]

    assert {(p["id"], p["published"]) for p in posts} == {
        (str(draft.id), False),
        (str(pending.id), False),
        (str(removed.id), True),
        (str(taken_down.id), False),
        (str(bare.id), True),
    }
    assert len(posts) == 5
    titles = {p["id"]: p["title"] for p in posts}
    assert titles[str(draft.id)] == "标题"
    assert titles[str(bare.id)] == "只有公开版"
    assert len((await _item(author, other_id))["posts"]) == 1


@pytest.mark.parametrize(
    ("body", "alt"),
    [
        ("![](/media/{name})\n![一棵树](/media/{name})\n![第二个](/media/{name})", "一棵树"),
        ('<img src="/media/{name}" alt="湖 &amp; 山">', "湖 & 山"),
        ("<img alt='船' src='/media/{name}'>", "船"),
        (r"![方括号 \[1\]](/media/{name})", "方括号 [1]"),
        ("![别的图](/other.png) ![  ](/media/{name})", ""),
        ("见 /media/{name}", ""),
    ],
)
async def test_图片页__描述取引用正文里第一个非空替代文字(
    app: FastAPI, author: httpx.AsyncClient, body: str, alt: str
) -> None:
    media_id, name = await _upload(app, author)
    await _Post(author).create(body.replace("{name}", name))

    assert (await _item(author, media_id))["alt"] == alt


async def test_图片页__工作稿没有描述时用公开正文里的(
    app: FastAPI, author: httpx.AsyncClient
) -> None:
    media_id, name, post = await _published(app, author)
    await post.save("正文")

    assert (await _item(author, media_id))["alt"] == "树"


async def test_公开接口给出文章语言__图片页的文章与描述带各自的语言(
    app: FastAPI, author: httpx.AsyncClient, db_session: AsyncSession
) -> None:
    media_id, name = await _upload(app, author)
    # describes the image, but has no working copy and so is listed after the zh post,
    # which comes first and has an empty alt
    await make_post(
        db_session, "en", published_at=_NOW, body=f"![a tree](/media/{name})", language="en"
    )
    zh = await _Post(author).create(f"![](/media/{name})")

    item = await _item(author, media_id)

    assert (item["alt"], item["altLanguage"]) == ("a tree", "en")
    assert {p["id"]: p["language"] for p in item["posts"]}[str(zh.id)] == "zh"
    assert sorted(p["language"] for p in item["posts"]) == ["en", "zh"]


async def test_公开接口给出文章语言__图片描述的语言跟给出它的正文走(
    app: FastAPI, author: httpx.AsyncClient
) -> None:
    media_id, name, post = await _published(app, author)
    # the draft is now English and no longer describes the image; readers' Chinese text does
    post.content["language"] = "en"
    await post.save(f"![](/media/{name})")

    item = await _item(author, media_id)

    assert (item["alt"], item["altLanguage"]) == ("树", "zh")
    # the title shown is the draft's, and so is its language
    assert [p["language"] for p in item["posts"]] == ["en"]

    await post.save(f"![a tree](/media/{name})")
    item = await _item(author, media_id)

    assert (item["alt"], item["altLanguage"]) == ("a tree", "en")


async def test_公开接口给出文章语言__没有描述时描述语言是中文(
    app: FastAPI, author: httpx.AsyncClient, db_session: AsyncSession
) -> None:
    media_id, name = await _upload(app, author)
    await make_post(db_session, "en", published_at=_NOW, body=f"![](/media/{name})", language="en")

    item = await _item(author, media_id)

    assert (item["alt"], item["altLanguage"]) == ("", "zh")


async def test_删除与恢复__删除后读取都404恢复后字节相同文章未改(
    app: FastAPI,
    author: httpx.AsyncClient,
    reader: httpx.AsyncClient,
    bucket: Any,
    db_session: AsyncSession,
) -> None:
    media_id, name, post = await _published(app, author)
    before = (await author.get(f"{_POSTS}/{post.id}")).json()

    deleted = await _delete(author, media_id)

    assert (deleted.status_code, deleted.content) == (204, b""), deleted.text
    assert (await reader.get(f"{_PUBLIC}/{name}")).status_code == 404
    assert (await author.get(f"{_MEDIA}/{media_id}/content")).status_code == 404
    assert _keys(bucket) == {_key(media_id, "trash")}
    listed = await _item(author, media_id)
    assert listed["deletedAt"] == "2030-01-01T15:00:00Z"
    assert [p["published"] for p in listed["posts"]] == [True]
    # still takes up room while it can be restored
    assert (await _list(author))["usage"]["totalBytes"] == len(_DATA)

    # sent again, as after a lost response: the time stays
    app.state.clock = lambda: _NOW + timedelta(days=1)
    assert (await _delete(author, media_id)).status_code == 204
    assert await _deleted_at(db_session, media_id) == _NOW

    app.state.clock = lambda: _NOW + timedelta(days=30)
    restored = await _restore(author, media_id)

    assert restored.status_code == 200, restored.text
    assert restored.json()["url"] == f"/media/{name}"
    assert restored.json()["usage"]["totalBytes"] == len(_DATA)
    again = await reader.get(f"{_PUBLIC}/{name}")
    assert (again.status_code, again.content) == (200, _DATA)
    assert (await author.get(f"{_POSTS}/{post.id}")).json() == before
    assert _keys(bucket) == {_key(media_id)}
    assert (await _item(author, media_id))["deletedAt"] is None
    # restoring what is not deleted changes nothing
    assert (await _restore(author, media_id)).status_code == 200


async def test_删除与恢复__超过30天的不能恢复不列出不计总量(
    app: FastAPI, author: httpx.AsyncClient, db_session: AsyncSession
) -> None:
    media_id, _ = await _upload(app, author)
    assert (await _delete(author, media_id)).status_code == 204
    await _set_deleted_at(db_session, media_id, _NOW - timedelta(days=31))

    response = await _restore(author, media_id)

    assert response.status_code == 410, response.text
    assert response.json()["message"] == _GONE
    listed = await _list(author)
    assert (listed["items"], listed["total"], listed["usage"]["totalBytes"]) == ([], 0, 0)
    assert await _deleted_at(db_session, media_id) is not None


async def test_删除与恢复__回收区里没有对象时410(
    app: FastAPI, author: httpx.AsyncClient, bucket: Any, db_session: AsyncSession
) -> None:
    media_id, _ = await _upload(app, author)
    assert (await _delete(author, media_id)).status_code == 204
    bucket.delete_object(Bucket=BUCKET, Key=_key(media_id, "trash"))

    response = await _restore(author, media_id)

    assert response.status_code == 410, response.text
    assert response.json()["message"] == _GONE
    assert await _deleted_at(db_session, media_id) == _NOW


@pytest.mark.parametrize("failure", ["出错", "原对象读不到"])
async def test_删除与恢复__复制失败时删除返回503且记录未标删(
    app: FastAPI,
    author: httpx.AsyncClient,
    bucket: Any,
    db_session: AsyncSession,
    monkeypatch: pytest.MonkeyPatch,
    failure: str,
) -> None:
    media_id, _ = await _upload(app, author)

    async def copy(source: str, target: str) -> bool:
        if failure == "出错":
            raise StorageUnavailable
        # a missing source, or access denied: neither leaves anything to restore from
        return False

    monkeypatch.setattr(app.state.storage, "copy", copy)

    response = await _delete(author, media_id)

    assert response.status_code == 503, response.text
    assert response.json()["message"] == "图片存储暂时不可用"
    assert await _deleted_at(db_session, media_id) is None
    assert _keys(bucket) == {_key(media_id)}


async def test_删除与恢复__删原对象失败仍204且读取404(
    app: FastAPI,
    author: httpx.AsyncClient,
    reader: httpx.AsyncClient,
    bucket: Any,
    monkeypatch: pytest.MonkeyPatch,
    caplog: pytest.LogCaptureFixture,
) -> None:
    media_id, name, _ = await _published(app, author)

    async def failing(key: str) -> None:
        raise StorageUnavailable

    monkeypatch.setattr(app.state.storage, "delete", failing)

    response = await _delete(author, media_id)

    assert response.status_code == 204, response.text
    assert (await reader.get(f"{_PUBLIC}/{name}")).status_code == 404
    assert _keys(bucket) == {_key(media_id), _key(media_id, "trash")}
    errors = [r.getMessage() for r in caplog.records if r.levelno == logging.ERROR]
    assert errors == [f"image object not removed: {_key(media_id)}"]
    # and the same when the copy in the trash cannot be removed after a restore
    assert (await _restore(author, media_id)).status_code == 200
    assert (await reader.get(f"{_PUBLIC}/{name}")).status_code == 200


@pytest.mark.parametrize("action", ["delete", "restore"])
async def test_删除与恢复__清理失败后再做一次会补清(
    app: FastAPI,
    author: httpx.AsyncClient,
    reader: httpx.AsyncClient,
    bucket: Any,
    db_session: AsyncSession,
    monkeypatch: pytest.MonkeyPatch,
    action: str,
) -> None:
    media_id, name, _ = await _published(app, author)
    if action == "restore":
        assert (await _delete(author, media_id)).status_code == 204
    act = _delete if action == "delete" else _restore
    real = app.state.storage.delete

    async def failing(key: str) -> None:
        raise StorageUnavailable

    monkeypatch.setattr(app.state.storage, "delete", failing)
    assert (await act(author, media_id)).status_code in (200, 204)
    assert _keys(bucket) == {_key(media_id), _key(media_id, "trash")}
    monkeypatch.setattr(app.state.storage, "delete", real)
    app.state.clock = lambda: _NOW + timedelta(days=1)

    again = await act(author, media_id)

    if action == "delete":
        assert again.status_code == 204, again.text
        assert _keys(bucket) == {_key(media_id, "trash")}
        assert await _deleted_at(db_session, media_id) == _NOW
    else:
        assert again.status_code == 200, again.text
        assert _keys(bucket) == {_key(media_id)}
        assert (await reader.get(f"{_PUBLIC}/{name}")).content == _DATA


async def test_删除与恢复__补清原对象途中恢复图片仍在(
    app: FastAPI,
    author: httpx.AsyncClient,
    bucket: Any,
    db_session: AsyncSession,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    media_id, _ = await _upload(app, author)
    assert (await _delete(author, media_id)).status_code == 204
    gate = _Gate(app, monkeypatch, "delete", _key(media_id))

    deleted, restored = await _while_held(
        db_session, gate, _delete(author, media_id), _restore(author, media_id)
    )

    assert (deleted.status_code, restored.status_code) == (204, 200)
    assert _keys(bucket) == {_key(media_id)}


async def test_删除与恢复__补清回收区途中再删除仍可找回(
    app: FastAPI,
    author: httpx.AsyncClient,
    bucket: Any,
    db_session: AsyncSession,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    media_id, _ = await _upload(app, author)
    gate = _Gate(app, monkeypatch, "delete", _key(media_id, "trash"))

    restored, deleted = await _while_held(
        db_session, gate, _restore(author, media_id), _delete(author, media_id)
    )

    assert (restored.status_code, deleted.status_code) == (200, 204)
    assert _keys(bucket) == {_key(media_id, "trash")}


async def test_删除与恢复__已删的图只有图片页读得到缩略图直到不能恢复(
    app: FastAPI,
    author: httpx.AsyncClient,
    reader: httpx.AsyncClient,
    bucket: Any,
    db_session: AsyncSession,
) -> None:
    media_id, name, _ = await _published(app, author)
    content = f"{_MEDIA}/{media_id}/content"
    wanted = {"deleted": "true"}
    # the images page may still ask this way for one that was restored meanwhile
    assert (await author.get(content, params=wanted)).content == _DATA
    assert (await _delete(author, media_id)).status_code == 204

    app.state.clock = lambda: _NOW + timedelta(days=30)
    kept = await author.get(content, params=wanted)

    assert (kept.status_code, kept.content) == (200, _DATA), kept.text
    assert kept.headers["content-type"] == "image/png"
    assert kept.headers["cache-control"] == "private, no-store"
    # the writing preview asks without it, and readers have no such way
    assert (await author.get(content)).status_code == 404
    assert (await reader.get(f"{_PUBLIC}/{name}", params=wanted)).status_code == 404
    app.state.clock = lambda: _NOW + timedelta(days=30, seconds=1)
    assert (await author.get(content, params=wanted)).status_code == 404
    app.state.clock = lambda: _NOW
    bucket.delete_object(Bucket=BUCKET, Key=_key(media_id, "trash"))
    assert (await author.get(content, params=wanted)).status_code == 404


async def test_只有作者能上传和管理图片__读已删的图同样被拒(
    app: FastAPI, postgres_url: str, author: httpx.AsyncClient
) -> None:
    media_id, _ = await _upload(app, author)
    assert (await _delete(author, media_id)).status_code == 204

    async with admin_client(postgres_url, app=app, sub=STRANGER) as client:
        response = await client.get(f"{_MEDIA}/{media_id}/content", params={"deleted": "true"})

    assert response.status_code == 403, response.text


@pytest.mark.parametrize("action", ["delete", "restore"])
async def test_删除与恢复__不存在的图片404(author: httpx.AsyncClient, action: str) -> None:
    response = await author.post(f"{_MEDIA}/{uuid.uuid4()}/{action}")

    assert response.status_code == 404, response.text
    assert response.json()["message"] == "图片不存在"


async def test_删除与恢复__没有文章引用的图片不会被自动删除(
    app: FastAPI,
    author: httpx.AsyncClient,
    reader: httpx.AsyncClient,
    bucket: Any,
    db_session: AsyncSession,
) -> None:
    media_id, name = await _upload(app, author, at=_NOW - timedelta(days=400))
    post = await _Post(author).create(_body(name))
    await post.publish()
    await post.save("正文")
    await post.publish()

    await _list(author)
    await reader.get(f"{_PUBLIC}/{name}")
    await _upload(app, author)

    assert await _deleted_at(db_session, media_id) is None
    assert _key(media_id) in _keys(bucket)
    assert (await _item(author, media_id))["posts"] == []


class _Gate:
    """Holds the first call to one storage operation on one key until opened."""

    def __init__(
        self, app: FastAPI, monkeypatch: pytest.MonkeyPatch, operation: str, key: str
    ) -> None:
        self.reached = asyncio.Event()
        self.opened = asyncio.Event()
        real = getattr(app.state.storage, operation)

        async def held(*args: str) -> Any:
            if args[0] == key and not self.reached.is_set():
                self.reached.set()
                await self.opened.wait()
            return await real(*args)

        monkeypatch.setattr(app.state.storage, operation, held)


async def _while_held(
    session: AsyncSession, gate: _Gate, first: Any, second: Any
) -> list[httpx.Response]:
    """Start `second` while `first` is held; let go once `second` is done or waits for a lock."""
    ahead = asyncio.ensure_future(first)
    await asyncio.wait_for(gate.reached.wait(), 10)
    behind = asyncio.ensure_future(second)
    waiting = text("SELECT count(*) FROM pg_locks WHERE NOT granted")
    for _ in range(1000):  # about ten seconds
        if behind.done() or (await session.execute(waiting)).scalar_one():
            break
        await asyncio.sleep(0.01)
    await session.rollback()
    gate.opened.set()
    return list(await asyncio.gather(ahead, behind))


async def test_删除与恢复__删除途中恢复图片仍在(
    app: FastAPI,
    author: httpx.AsyncClient,
    reader: httpx.AsyncClient,
    bucket: Any,
    db_session: AsyncSession,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    media_id, name, _ = await _published(app, author)
    gate = _Gate(app, monkeypatch, "delete", _key(media_id))

    deleted, restored = await _while_held(
        db_session, gate, _delete(author, media_id), _restore(author, media_id)
    )

    assert (deleted.status_code, restored.status_code) == (204, 200)
    assert _keys(bucket) == {_key(media_id)}
    assert (await reader.get(f"{_PUBLIC}/{name}")).content == _DATA


async def test_删除与恢复__恢复途中再删除仍可找回(
    app: FastAPI,
    author: httpx.AsyncClient,
    bucket: Any,
    db_session: AsyncSession,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    media_id, _ = await _upload(app, author)
    assert (await _delete(author, media_id)).status_code == 204
    gate = _Gate(app, monkeypatch, "delete", _key(media_id, "trash"))

    restored, deleted = await _while_held(
        db_session, gate, _restore(author, media_id), _delete(author, media_id)
    )

    assert (restored.status_code, deleted.status_code) == (200, 204)
    assert _keys(bucket) == {_key(media_id, "trash")}
    assert (await _restore(author, media_id)).status_code == 200
    assert _keys(bucket) == {_key(media_id)}


async def test_删除与恢复__同时删除两次只复制一次(
    app: FastAPI,
    author: httpx.AsyncClient,
    bucket: Any,
    db_session: AsyncSession,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    media_id, _ = await _upload(app, author)
    gate = _Gate(app, monkeypatch, "copy", _key(media_id))

    responses = await _while_held(
        db_session, gate, _delete(author, media_id), _delete(author, media_id)
    )

    assert [r.status_code for r in responses] == [204, 204]
    assert _keys(bucket) == {_key(media_id, "trash")}


@pytest.mark.parametrize("action", ["delete", "restore"])
async def test_删除与恢复__提交后清理前被反向操作则不清理(
    app: FastAPI,
    author: httpx.AsyncClient,
    bucket: Any,
    monkeypatch: pytest.MonkeyPatch,
    action: str,
) -> None:
    media_id, _ = await _upload(app, author)
    if action == "restore":
        assert (await _delete(author, media_id)).status_code == 204
    inverse = _restore if action == "delete" else _delete
    real = media_repositories.lock
    calls = 0

    async def lock(
        session: AsyncSession, wanted: uuid.UUID, *, owner_id: str | None
    ) -> Media | None:
        nonlocal calls
        calls += 1
        # the second lock is the one taken to clean up, after the change was committed
        if calls == 2:
            assert (await inverse(author, media_id)).status_code in (200, 204)
        return await real(session, wanted, owner_id=owner_id)

    monkeypatch.setattr(media_repositories, "lock", lock)

    response = await (_delete if action == "delete" else _restore)(author, media_id)

    assert response.status_code in (200, 204), response.text
    expected = "media" if action == "delete" else "trash"
    assert _keys(bucket) == {_key(media_id, expected)}


@pytest.mark.parametrize(
    ("options", "status", "code"),
    [
        ({"cookie": None}, 401, "unauthenticated"),
        ({"sub": STRANGER}, 403, "not_author"),
        ({"origin": "https://curryxu.com"}, 403, "origin_not_allowed"),
    ],
    ids=["未登录", "非作者", "其他来源"],
)
async def test_只有作者能上传和管理图片__列表删除恢复被拒且什么都不变(
    app: FastAPI,
    postgres_url: str,
    author: httpx.AsyncClient,
    bucket: Any,
    db_session: AsyncSession,
    options: dict[str, Any],
    status: int,
    code: str,
) -> None:
    kept, _ = await _upload(app, author)
    gone, _ = await _upload(app, author)
    assert (await _delete(author, gone)).status_code == 204
    before = _keys(bucket)

    async with admin_client(postgres_url, app=app, **options) as client:
        responses = [await _delete(client, kept), await _restore(client, gone)]
        # reading needs no Origin
        if "origin" not in options:
            responses.append(await client.get(_MEDIA))

    for response in responses:
        assert response.status_code == status, response.text
        assert response.json()["code"] == code
    assert await _deleted_at(db_session, kept) is None
    assert await _deleted_at(db_session, gone) == _NOW
    assert _keys(bucket) == before


@pytest.fixture
async def writers(
    app: FastAPI, postgres_url: str, db_session: AsyncSession
) -> AsyncIterator[tuple[httpx.AsyncClient, httpx.AsyncClient]]:
    """Two invited writers, sharing the app with the site owner."""
    await add_writer(db_session, WRITER)
    open_writing_in(app)
    await add_writer(db_session, WRITER_B)
    async with (
        admin_client(postgres_url, app=app, sub=WRITER) as first,
        admin_client(postgres_url, app=app, sub=WRITER_B) as second,
    ):
        yield first, second


@pytest.mark.parametrize("state", ["in_use", "deleted"])
@pytest.mark.parametrize("actor", ["another_writer", "owner"])
async def test_图片按账号隔离__别人的图片(
    author: httpx.AsyncClient,
    writers: tuple[httpx.AsyncClient, httpx.AsyncClient],
    app: FastAPI,
    bucket: Any,
    db_session: AsyncSession,
    actor: str,
    state: str,
) -> None:
    writer, another = writers
    other = another if actor == "another_writer" else author
    media_id, _ = await _upload(app, writer)
    if state == "deleted":
        assert (await _delete(writer, media_id)).status_code == 204
    before = (_keys(bucket), await _deleted_at(db_session, media_id))

    listed = await _list(other)

    async def attempts(wanted: uuid.UUID) -> list[tuple[int, Any]]:
        responses = [
            await other.get(f"{_MEDIA}/{wanted}/content"),
            await other.get(f"{_MEDIA}/{wanted}/content", params={"deleted": "true"}),
            await _delete(other, wanted),
            await _restore(other, wanted),
        ]
        return [(response.status_code, response.json()) for response in responses]

    refused, missing = await attempts(media_id), await attempts(uuid.uuid4())

    assert (listed["items"], listed["total"]) == ([], 0)
    assert [status for status, _ in missing] == [404] * 4
    assert refused == missing
    assert (_keys(bucket), await _deleted_at(db_session, media_id)) == before
    params = {"deleted": "true"} if state == "deleted" else {}
    assert (await writer.get(f"{_MEDIA}/{media_id}/content", params=params)).content == _DATA
    assert [i["id"] for i in (await _list(writer))["items"]] == [str(media_id)]


async def test_图片按账号隔离__别人的草稿引用了我的图片(
    author: httpx.AsyncClient,
    writers: tuple[httpx.AsyncClient, httpx.AsyncClient],
    app: FastAPI,
    db_session: AsyncSession,
) -> None:
    writer, another = writers
    media_id, name = await _upload(app, writer)
    mine = await _Post(writer).create(_body(name))
    theirs = {"id": str(uuid.uuid4()), "slug": "b", "title": "乙的草稿"}
    created = await another.post(_POSTS, json=theirs | {"bodyMarkdown": _body(name)})
    assert created.status_code == 201, created.text
    # written directly: public versions of others, the site owner's included
    await make_post(db_session, "owners", published_at=_NOW, title="站长的", body=_body(name))
    public = await make_post(
        db_session, "public-b", published_at=_NOW, title="乙发布的", body=_body(name)
    )
    public.user_id = WRITER_B
    await db_session.commit()

    posts = (await _item(writer, media_id))["posts"]

    assert [post["id"] for post in posts] == [str(mine.id)]


async def test_图片按账号隔离__删掉的图片不归站长(
    author: httpx.AsyncClient,
    writers: tuple[httpx.AsyncClient, httpx.AsyncClient],
    app: FastAPI,
    db_session: AsyncSession,
) -> None:
    writer, _ = writers
    media_id, _ = await _upload(app, writer)

    assert (await _delete(writer, media_id)).status_code == 204

    owner_of = select(Media.user_id).where(Media.id == media_id)
    assert (await db_session.execute(owner_of)).scalar_one() == WRITER
    assert (await _list(author))["items"] == []
    assert (await _restore(author, media_id)).status_code == 404
    content = await author.get(f"{_MEDIA}/{media_id}/content", params={"deleted": "true"})
    assert content.status_code == 404
    assert (await _restore(writer, media_id)).status_code == 200


async def test_图片按账号隔离__没有工作稿的旧文章仍列出(
    app: FastAPI, author: httpx.AsyncClient, db_session: AsyncSession
) -> None:
    media_id, name = await _upload(app, author)
    old = await make_post(db_session, "old", published_at=_NOW, body=_body(name))

    posts = (await _item(author, media_id))["posts"]

    assert [(post["id"], post["published"]) for post in posts] == [(str(old.id), True)]


def _stored(size_bytes: int, user_id: str | None) -> Media:
    old = _NOW - timedelta(days=60)
    return Media(
        id=uuid.uuid4(),
        ext="png",
        width=1,
        height=1,
        size_bytes=size_bytes,
        created_at=old,
        updated_at=old,
        user_id=user_id,
    )


async def test_图片页只显示自己的用量__各看各的(
    app: FastAPI, postgres_url: str, author: httpx.AsyncClient, db_session: AsyncSession
) -> None:
    mb = 1024**2
    await add_writer(db_session, WRITER)
    open_writing_in(app)
    db_session.add_all([_stored(300 * mb, None), _stored(24 * mb, WRITER)])
    await db_session.commit()

    async with admin_client(postgres_url, app=app, sub=WRITER) as writer:
        theirs = (await _list(writer))["usage"]
    mine = (await _list(author))["usage"]

    assert theirs == {
        "totalBytes": 24 * mb,
        "totalLimitBytes": 200 * mb,
        "todayCount": 0,
        "dailyLimit": 20,
    }
    assert mine == {
        "totalBytes": 300 * mb,
        "totalLimitBytes": 2 * 1024**3,
        "todayCount": 0,
        "dailyLimit": 50,
    }


async def test_图片页只显示自己的用量__代存计入站长(
    app: FastAPI, postgres_url: str, author: httpx.AsyncClient, db_session: AsyncSession
) -> None:
    await add_writer(db_session, WRITER)
    open_writing_in(app)
    state = app.state
    store = DraftStore(state.session_factory, state.storage, state.clock, state.reader_memory, SITE)
    package = _package("![一]({{a}})\n![二]({{b}})\n", {"a": png(20, 10), "b": png(30, 40)})

    async with admin_client(postgres_url, app=app, sub=WRITER) as writer:
        before = (await _list(author))["usage"], (await _list(writer))["usage"]
        assert (await store.store(package)).status == "saved"
        after = (await _list(author))["usage"], (await _list(writer))["usage"]

    assert after[0]["todayCount"] == before[0]["todayCount"] + 2
    assert after[1] == before[1]

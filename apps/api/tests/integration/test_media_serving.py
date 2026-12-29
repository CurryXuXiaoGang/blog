"""Reading images: what readers may see, what the author sees, the daily cap, and publishing.

Real PostgreSQL; the bucket is moto's, behind an endpoint that does not resolve (design D26).
"""

from __future__ import annotations

import logging
import re
import uuid
from collections.abc import AsyncIterator, Iterator
from datetime import UTC, datetime
from typing import Any

import boto3
import httpx
import pytest
from fastapi import FastAPI
from moto import mock_aws
from sqlalchemy import update
from sqlalchemy.ext.asyncio import AsyncSession

from app.content.media.models import Media
from app.core.quota import DailyByteCounter
from tests.auth_keys import jwks
from tests.image_samples import png
from tests.integration.admin_client import JWK, STRANGER, admin_client, build_app, token

ENDPOINT = "http://s3.invalid"
REGION = "ap-southeast-1"
BUCKET = "curryxu-media-test"
_ADMIN_MEDIA = "/api/v1/admin/media"
_PUBLIC = "/api/v1/media"
_POSTS = "/api/v1/admin/posts"
_DATA = png(20, 10)
# 23:00 in Shanghai on 1 January 2030
_NOW = datetime(2030, 1, 1, 15, 0, tzinfo=UTC)
_MISSING = {
    "field": "bodyMarkdown",
    "code": "missing_image",
    "message": "正文里有没传上去或已删除的图片",
}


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
    """No cookie and no Origin; shares the running app with the author."""
    transport = httpx.ASGITransport(app=app, raise_app_exceptions=False)
    async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
        yield client


@pytest.fixture
def reads(app: FastAPI, monkeypatch: pytest.MonkeyPatch) -> list[str]:
    """The keys read from the bucket."""
    keys: list[str] = []
    real = app.state.storage.get

    async def recorded(key: str) -> bytes | None:
        keys.append(key)
        data: bytes | None = await real(key)
        return data

    monkeypatch.setattr(app.state.storage, "get", recorded)
    return keys


async def _upload(author: httpx.AsyncClient) -> tuple[uuid.UUID, str]:
    """The id of a new image and its name in the public address."""
    media_id = uuid.uuid4()
    response = await author.put(f"{_ADMIN_MEDIA}/{media_id}", content=_DATA)
    assert response.status_code == 201, response.text
    return media_id, response.json()["url"].removeprefix("/media/")


def _body(*names: str) -> str:
    return "正文\n\n" + "\n".join(f"![树](/media/{name})" for name in names)


class _Post:
    """One post written through the authoring API."""

    def __init__(self, author: httpx.AsyncClient) -> None:
        self.author = author
        self.id = uuid.uuid4()
        self.version = 1
        self.content = {
            "slug": f"p-{self.id.hex[:12]}",
            "title": "标题",
            "summary": "摘要",
            "bodyMarkdown": "正文",
        }

    async def create(self, body: str) -> _Post:
        self.content["bodyMarkdown"] = body
        response = await self.author.post(_POSTS, json={"id": str(self.id), **self.content})
        assert response.status_code == 201, response.text
        self.version = response.json()["version"]
        return self

    async def save(self, body: str) -> None:
        self.content["bodyMarkdown"] = body
        response = await self.author.put(
            f"{_POSTS}/{self.id}", json={**self.content, "version": self.version}
        )
        assert response.status_code == 200, response.text
        self.version = response.json()["version"]

    async def send(self, action: str) -> httpx.Response:
        response = await self.author.post(
            f"{_POSTS}/{self.id}/{action}", json={"version": self.version}
        )
        if response.status_code == 200:
            self.version = response.json()["version"]
        return response

    async def publish(self) -> None:
        response = await self.send("publish")
        assert response.status_code == 200, response.text

    async def unpublish(self) -> None:
        response = await self.send("unpublish")
        assert response.status_code == 200, response.text


async def _published(author: httpx.AsyncClient) -> tuple[uuid.UUID, str, _Post]:
    media_id, name = await _upload(author)
    post = await _Post(author).create(_body(name))
    await post.publish()
    return media_id, name, post


async def _mark_deleted(session: AsyncSession, media_id: uuid.UUID, at: datetime | None) -> None:
    await session.execute(update(Media).where(Media.id == media_id).values(deleted_at=at))
    await session.commit()


def _assert_not_found(response: httpx.Response) -> None:
    assert response.status_code == 404, response.text
    assert response.headers["content-type"].startswith("application/problem+json")
    assert response.headers["cache-control"] == "no-store"
    assert response.json()["message"] == "图片不存在"
    assert "set-cookie" not in response.headers


async def test_只有已发布文章的图片对外__草稿下线未更新与不存在响应相同(
    author: httpx.AsyncClient, reader: httpx.AsyncClient, reads: list[str]
) -> None:
    _, in_draft = await _upload(author)
    await _Post(author).create(_body(in_draft))
    _, unpublished = await _upload(author)
    taken_down = await _Post(author).create(_body(unpublished))
    await taken_down.publish()
    await taken_down.unpublish()
    _, not_updated = await _upload(author)
    changed = await _Post(author).create("正文")
    await changed.publish()
    await changed.save(_body(not_updated))
    missing = f"{uuid.uuid4().hex}-20x10.png"

    responses = [
        await reader.get(f"{_PUBLIC}/{name}")
        for name in (in_draft, unpublished, not_updated, missing)
    ]

    for response in responses:
        _assert_not_found(response)
    assert len({response.content for response in responses}) == 1
    assert reads == []

    # 「更新」 takes effect on the next request
    await changed.publish()
    assert (await reader.get(f"{_PUBLIC}/{not_updated}")).status_code == 200


async def test_只有已发布文章的图片对外__两篇共用先后下线(
    author: httpx.AsyncClient, reader: httpx.AsyncClient
) -> None:
    _, name, first = await _published(author)
    second = await _Post(author).create(_body(name))
    await second.publish()

    await first.unpublish()
    one_left = await reader.get(f"{_PUBLIC}/{name}")
    await second.unpublish()
    none_left = await reader.get(f"{_PUBLIC}/{name}")

    assert one_left.status_code == 200
    _assert_not_found(none_left)


async def test_删除与恢复__删除后公开地址404恢复后字节相同(
    author: httpx.AsyncClient, reader: httpx.AsyncClient, db_session: AsyncSession
) -> None:
    media_id, name, _ = await _published(author)

    await _mark_deleted(db_session, media_id, _NOW)
    _assert_not_found(await reader.get(f"{_PUBLIC}/{name}"))

    await _mark_deleted(db_session, media_id, None)
    restored = await reader.get(f"{_PUBLIC}/{name}")
    assert (restored.status_code, restored.content) == (200, _DATA)


async def test_公开读取不涉及登录__200带缓存头且不写Cookie(
    author: httpx.AsyncClient, reader: httpx.AsyncClient
) -> None:
    _, name, _ = await _published(author)

    response = await reader.get(f"{_PUBLIC}/{name}")

    assert response.status_code == 200, response.text
    assert response.content == _DATA
    assert response.headers["content-type"] == "image/png"
    assert re.fullmatch(r'"[^"]+"', response.headers["etag"])
    assert response.headers["cache-control"] == "no-cache"
    assert response.headers["x-content-type-options"] == "nosniff"
    assert "set-cookie" not in response.headers


async def test_公开读取不涉及登录__带登录Cookie访问草稿图片404且不取公钥不记令牌(
    app: FastAPI,
    author: httpx.AsyncClient,
    reader: httpx.AsyncClient,
    caplog: pytest.LogCaptureFixture,
) -> None:
    _, name = await _upload(author)
    await _Post(author).create(_body(name))
    fetched: list[str] = []

    def serve_keys(request: httpx.Request) -> httpx.Response:
        fetched.append(str(request.url))
        return httpx.Response(200, json=jwks(JWK))

    cookie = token()
    caplog.set_level(logging.DEBUG)
    async with httpx.AsyncClient(transport=httpx.MockTransport(serve_keys)) as keys:
        # a fresh verifier cache: reading the cookie would have to ask for the key
        app.state.token_verifier = type(app.state.token_verifier)(
            app.state.settings.auth_service_url, keys
        )
        caplog.clear()
        signed_in = await reader.get(f"{_PUBLIC}/{name}", headers={"Cookie": f"cx_access={cookie}"})
        anonymous = await reader.get(f"{_PUBLIC}/{name}")
        public_requests = list(fetched)
        logged = caplog.text
        # the counter is wired: the same cookie on the authoring API does fetch the key
        await reader.get(_POSTS, headers={"Cookie": f"cx_access={cookie}"})

    _assert_not_found(signed_in)
    assert (signed_in.content, signed_in.headers) == (anonymous.content, anonymous.headers)
    assert public_requests == []
    assert len(fetched) == 1
    for part in (cookie, *cookie.split(".")[1:]):
        assert part not in logged


async def test_公开读取不涉及登录__缓存复验304不读桶下线后404(
    author: httpx.AsyncClient, reader: httpx.AsyncClient, reads: list[str]
) -> None:
    _, name, post = await _published(author)
    etag = (await reader.get(f"{_PUBLIC}/{name}")).headers["etag"]
    reads.clear()

    again = await reader.get(f"{_PUBLIC}/{name}", headers={"If-None-Match": etag})
    stale = await reader.get(f"{_PUBLIC}/{name}", headers={"If-None-Match": '"other"'})

    assert (again.status_code, again.content) == (304, b"")
    assert again.headers["etag"] == etag
    assert again.headers["cache-control"] == "no-cache"
    assert again.headers["x-content-type-options"] == "nosniff"
    assert (stale.status_code, len(reads)) == (200, 1)

    await post.unpublish()
    _assert_not_found(await reader.get(f"{_PUBLIC}/{name}", headers={"If-None-Match": etag}))


@pytest.mark.parametrize(
    "altered",
    [
        "{hex}-21x10.png",
        "{hex}-20x11.png",
        "{hex}-020x10.png",
        "{hex}-20x10.jpg",
        "{hex}-20x10.png.png",
        "{hex}.png",
        "{upper}-20x10.png",
        "{uuid}-20x10.png",
        "nothing",
    ],
)
async def test_图片地址稳定__名字与库里不符得404(
    author: httpx.AsyncClient, reader: httpx.AsyncClient, altered: str
) -> None:
    media_id, name, _ = await _published(author)
    assert (await reader.get(f"{_PUBLIC}/{name}")).status_code == 200

    other = altered.format(hex=media_id.hex, upper=media_id.hex.upper(), uuid=media_id)

    _assert_not_found(await reader.get(f"{_PUBLIC}/{other}"))


async def test_公开读取__桶里没有对象时404并记错误日志(
    author: httpx.AsyncClient,
    reader: httpx.AsyncClient,
    bucket: Any,
    caplog: pytest.LogCaptureFixture,
) -> None:
    media_id, name, _ = await _published(author)
    bucket.delete_object(Bucket=BUCKET, Key=f"media/{media_id.hex}.png")
    caplog.clear()

    response = await reader.get(f"{_PUBLIC}/{name}")

    _assert_not_found(response)
    errors = [r.getMessage() for r in caplog.records if r.levelno == logging.ERROR]
    assert errors == [f"image object missing: media/{media_id.hex}.png"]


async def test_公开读取__读桶时不占数据库连接(
    app: FastAPI,
    author: httpx.AsyncClient,
    reader: httpx.AsyncClient,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    _, name, _ = await _published(author)
    held: list[int] = []
    real = app.state.storage.get

    async def recorded(key: str) -> bytes | None:
        held.append(app.state.session_factory.kw["bind"].pool.checkedout())
        data: bytes | None = await real(key)
        return data

    monkeypatch.setattr(app.state.storage, "get", recorded)

    assert (await reader.get(f"{_PUBLIC}/{name}")).status_code == 200
    assert held == [0]


async def test_读者流量上限__超限429复验照常次日恢复(
    app: FastAPI, author: httpx.AsyncClient, reader: httpx.AsyncClient
) -> None:
    assert app.state.reader_traffic.limit == 3 * 1024**3
    _, name, post = await _published(author)
    app.state.reader_traffic = DailyByteCounter(2 * len(_DATA))
    address = f"{_PUBLIC}/{name}"

    first = await reader.get(address)
    # not counted: nothing is sent
    revalidated = [
        await reader.get(address, headers={"If-None-Match": first.headers["etag"]})
        for _ in range(3)
    ]
    second = await reader.get(address)
    refused = await reader.get(address)

    assert [first.status_code, second.status_code] == [200, 200]
    assert [r.status_code for r in revalidated] == [304, 304, 304]
    # a limit that was set, not a fault: not counted among the server errors the alarm watches
    assert refused.status_code == 429, refused.text
    assert refused.headers["cache-control"] == "no-store"
    assert refused.headers["content-type"].startswith("application/problem+json")
    # one hour to midnight in Shanghai
    assert refused.headers["retry-after"] == "3600"
    assert refused.json()["message"] == "今天的图片流量已用完，明天 00:00 后恢复"
    assert "etag" not in refused.headers
    still = await reader.get(address, headers={"If-None-Match": first.headers["etag"]})
    assert still.status_code == 304
    assert (await reader.get(f"/api/v1/posts/{post.content['slug']}")).status_code == 200

    app.state.clock = lambda: datetime(2030, 1, 1, 16, 0, tzinfo=UTC)
    assert (await reader.get(address)).status_code == 200


async def test_预览显示未发布的图片__作者读到草稿图片且不许缓存与跨源(
    author: httpx.AsyncClient, reader: httpx.AsyncClient
) -> None:
    media_id, name = await _upload(author)
    await _Post(author).create(_body(name))

    response = await author.get(f"{_ADMIN_MEDIA}/{media_id}/content")

    assert response.status_code == 200, response.text
    assert response.content == _DATA
    assert response.headers["content-type"] == "image/png"
    assert response.headers["cross-origin-resource-policy"] == "same-origin"
    assert response.headers["x-content-type-options"] == "nosniff"
    assert response.headers["cache-control"] == "private, no-store"
    _assert_not_found(await reader.get(f"{_PUBLIC}/{name}"))


async def test_预览显示未发布的图片__已删除与不存在的图片作者得404(
    author: httpx.AsyncClient, db_session: AsyncSession
) -> None:
    media_id, _ = await _upload(author)
    await _mark_deleted(db_session, media_id, _NOW)

    for wanted in (media_id, uuid.uuid4()):
        response = await author.get(f"{_ADMIN_MEDIA}/{wanted}/content")

        assert response.status_code == 404, response.text
        assert response.json()["message"] == "图片不存在"
        assert response.headers["cache-control"] == "private, no-store"


@pytest.mark.parametrize(
    ("options", "status"),
    [({"cookie": None}, 401), ({"sub": STRANGER}, 403)],
    ids=["未登录", "非作者"],
)
async def test_只有作者能上传和管理图片__读取时不透露图片是否存在(
    app: FastAPI,
    postgres_url: str,
    author: httpx.AsyncClient,
    options: dict[str, Any],
    status: int,
) -> None:
    media_id, _ = await _upload(author)

    async with admin_client(postgres_url, app=app, **options) as client:
        existing = await client.get(f"{_ADMIN_MEDIA}/{media_id}/content")
        missing = await client.get(f"{_ADMIN_MEDIA}/{uuid.uuid4()}/content")

    assert (existing.status_code, missing.status_code) == (status, status)
    assert existing.content == missing.content


@pytest.mark.parametrize("why", ["从没传上去", "已删除"])
async def test_发布时图片必须在__缺图时拒绝发布删掉引用后成功(
    author: httpx.AsyncClient, reader: httpx.AsyncClient, db_session: AsyncSession, why: str
) -> None:
    kept_id, kept = await _upload(author)
    if why == "已删除":
        gone_id, gone = await _upload(author)
        await _mark_deleted(db_session, gone_id, _NOW)
    else:
        gone = f"{uuid.uuid4().hex}-20x10.png"
    post = await _Post(author).create("正文")
    # saving does not look
    await post.save(_body(kept, gone))

    refused = await post.send("publish")

    assert refused.status_code == 400, refused.text
    assert refused.json()["code"] == "validation_failed"
    assert refused.json()["errors"] == [_MISSING]
    assert (await author.get(f"{_POSTS}/{post.id}")).json()["status"] == "draft"

    await post.save(_body(kept))
    await post.publish()
    assert (await reader.get(f"{_PUBLIC}/{kept}")).status_code == 200


async def test_发布时图片必须在__更新被拒时读者看到的内容不变(
    author: httpx.AsyncClient, reader: httpx.AsyncClient
) -> None:
    _, _, post = await _published(author)
    before = (await reader.get(f"/api/v1/posts/{post.content['slug']}")).json()
    await post.save(_body(f"{uuid.uuid4().hex}-20x10.png"))

    refused = await post.send("publish")

    assert refused.status_code == 400, refused.text
    assert refused.json()["errors"] == [_MISSING]
    assert (await reader.get(f"/api/v1/posts/{post.content['slug']}")).json() == before


async def test_发布时图片必须在__内容没变但图片已删除时也拒绝(
    author: httpx.AsyncClient, db_session: AsyncSession
) -> None:
    media_id, _, post = await _published(author)
    await _mark_deleted(db_session, media_id, _NOW)

    refused = await post.send("publish")

    assert refused.status_code == 400, refused.text
    assert refused.json()["errors"] == [_MISSING]


async def test_读者流量上限__超限后不读桶(
    app: FastAPI, author: httpx.AsyncClient, reader: httpx.AsyncClient, reads: list[str]
) -> None:
    _, name, _ = await _published(author)
    app.state.reader_traffic = DailyByteCounter(len(_DATA) - 1)

    refused = await reader.get(f"{_PUBLIC}/{name}")

    assert refused.status_code == 429, refused.text
    assert refused.headers["cache-control"] == "no-store"
    assert reads == []


async def test_公开读取不涉及登录__删除后带ETag复验得404(
    author: httpx.AsyncClient, reader: httpx.AsyncClient, db_session: AsyncSession
) -> None:
    media_id, name, _ = await _published(author)
    etag = (await reader.get(f"{_PUBLIC}/{name}")).headers["etag"]

    await _mark_deleted(db_session, media_id, _NOW)

    _assert_not_found(await reader.get(f"{_PUBLIC}/{name}", headers={"If-None-Match": etag}))


@pytest.mark.parametrize(
    "altered",
    [
        "{hex}-1x1.png",
        "{hex}-020x10.png",
        "{hex}-20x10.jpg",
        "{hex}-20x10.jpeg",
        "{hex}-20x10.PNG",
        "{hex}-20x10.png.png",
        "{upper}-20x10.png",
    ],
)
async def test_发布时图片必须在__地址与图片不符时拒绝发布(
    author: httpx.AsyncClient, altered: str
) -> None:
    media_id, name = await _upload(author)
    wrong = altered.format(hex=media_id.hex, upper=media_id.hex.upper())
    # beside a right address of the same image, which must not excuse the wrong one
    post = await _Post(author).create(_body(name, wrong))

    refused = await post.send("publish")

    assert refused.status_code == 400, refused.text
    assert refused.json()["errors"] == [_MISSING]


async def test_发布时图片必须在__地址后接标点或查询串照常发布(
    author: httpx.AsyncClient,
) -> None:
    _, name = await _upload(author)
    body = (
        f"![树](/media/{name}?v=1)\n\n见 /media/{name}. 以及 /media/{name}。\n"
        f'<img src="/media/{name}">'
    )
    post = await _Post(author).create(body)

    await post.publish()

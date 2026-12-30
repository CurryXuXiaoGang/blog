"""A package stored as a draft: nothing already there is changed, and sending again adds nothing.

Real PostgreSQL; the bucket is moto's, behind an endpoint that does not resolve (design D26).
"""

from __future__ import annotations

import uuid
from collections.abc import AsyncIterator, Iterator
from datetime import UTC, datetime
from typing import Any

import boto3
import httpx
import pytest
from fastapi import FastAPI
from moto import mock_aws
from sqlalchemy import func, select
from sqlalchemy.exc import OperationalError
from sqlalchemy.ext.asyncio import AsyncSession

from app.content.inbox.package import Package, PackageImage, media_id, post_id
from app.content.inbox.service import DraftStore, Outcome
from app.content.media.models import Media
from app.content.media.service import TOTAL_LIMIT_BYTES, MediaService
from app.content.models import PostWorkingCopy
from app.core.errors import ConflictError, TooManyRequestsError
from app.core.images import clean_image
from app.core.storage import StorageUnavailable
from tests.image_samples import png
from tests.integration.admin_client import SITE, admin_client, build_app

ENDPOINT = "http://s3.invalid"
REGION = "ap-southeast-1"
BUCKET = "curryxu-media-test"
_POSTS = "/api/v1/admin/posts"
_MEDIA = "/api/v1/admin/media"
_PUBLIC = "/api/v1/media"
_DATA = png(20, 10)
_BODY = "开头\n\n![示意图]({{home}})\n"
# 23:00 in Shanghai on 1 January 2030
_NOW = datetime(2030, 1, 1, 15, 0, tzinfo=UTC)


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
def store(author: httpx.AsyncClient, app: FastAPI) -> DraftStore:
    state = app.state
    return DraftStore(state.session_factory, state.storage, state.clock, state.reader_memory, SITE)


def _package(body: str = _BODY, images: dict[str, bytes] | None = None) -> Package:
    pictures = {"home": _DATA} if images is None else images
    return Package(
        slug="hello",
        title="你好",
        summary="一句话",
        body=body,
        images=tuple(PackageImage(name, f"{name}.png", data) for name, data in pictures.items()),
    )


async def _draft(author: httpx.AsyncClient, draft_id: uuid.UUID) -> dict[str, Any]:
    response = await author.get(f"{_POSTS}/{draft_id}")
    assert response.status_code == 200, response.text
    body: dict[str, Any] = response.json()
    return body


async def _write(author: httpx.AsyncClient, **content: str) -> uuid.UUID:
    """A post written by hand."""
    draft_id = uuid.uuid4()
    fields = {"slug": "hello", "title": "手写", "summary": "摘要", "bodyMarkdown": "正文"}
    response = await author.post(_POSTS, json={"id": str(draft_id)} | fields | content)
    assert response.status_code == 201, response.text
    return draft_id


async def _save(author: httpx.AsyncClient, draft_id: uuid.UUID, **changes: str) -> None:
    draft = await _draft(author, draft_id)
    names = ("version", "slug", "title", "summary", "bodyMarkdown")
    content = {name: draft[name] for name in names} | changes
    response = await author.put(f"{_POSTS}/{draft_id}", json=content)
    assert response.status_code == 200, response.text


async def _act(author: httpx.AsyncClient, draft_id: uuid.UUID, action: str) -> None:
    version = (await _draft(author, draft_id))["version"]
    response = await author.post(f"{_POSTS}/{draft_id}/{action}", json={"version": version})
    assert response.status_code in (200, 204), response.text


async def _delete_image(author: httpx.AsyncClient, image_id: uuid.UUID) -> None:
    response = await author.post(f"{_MEDIA}/{image_id}/delete")
    assert response.status_code == 204, response.text


async def _upload(author: httpx.AsyncClient, data: bytes) -> tuple[uuid.UUID, str]:
    image_id = uuid.uuid4()
    response = await author.put(f"{_MEDIA}/{image_id}", content=data)
    assert response.status_code == 201, response.text
    return image_id, response.json()["url"]


async def _counts(session: AsyncSession) -> tuple[int, int]:
    """Working copies, deleted ones too, and images."""
    drafts = await session.execute(select(func.count()).select_from(PostWorkingCopy))
    images = await session.execute(select(func.count()).select_from(Media))
    counts = drafts.scalar_one(), images.scalar_one()
    await session.rollback()
    return counts


def _assert_rejected(outcome: Outcome, field: str, code: str) -> None:
    assert outcome.status == "rejected", outcome
    assert [(error["field"], error["code"]) for error in outcome.errors] == [(field, code)]
    assert outcome.message == outcome.errors[0]["message"]
    assert outcome.post_id is None


async def test_投递的文章存成草稿_图文可发布(
    store: DraftStore, author: httpx.AsyncClient, reader: httpx.AsyncClient
) -> None:
    package = _package()

    outcome = await store.store(package)

    assert (outcome.status, outcome.errors) == ("saved", [])
    assert outcome.post_id == post_id(package)
    draft = await _draft(author, post_id(package))
    url = f"/media/{media_id(_DATA).hex}-20x10.png"
    assert draft["bodyMarkdown"] == f"开头\n\n![示意图]({url})\n"
    assert (draft["slug"], draft["title"], draft["summary"]) == ("hello", "你好", "一句话")
    assert draft["status"] == "draft"
    public = url.removeprefix("/media/")
    assert (await reader.get("/api/v1/posts/hello")).status_code == 404
    assert (await reader.get("/api/v1/posts")).json()["items"] == []
    assert (await reader.get(f"{_PUBLIC}/{public}")).status_code == 404

    await _act(author, post_id(package), "publish")

    shown = await reader.get("/api/v1/posts/hello")
    assert shown.status_code == 200
    assert url in shown.json()["bodyMarkdown"]
    assert (await reader.get(f"{_PUBLIC}/{public}")).content != b""
    assert (await reader.get(f"{_PUBLIC}/{public}")).status_code == 200


async def test_投递的文章存成草稿_收件对象名不是图片地址(
    store: DraftStore, reader: httpx.AsyncClient, bucket: Any
) -> None:
    assert (await store.store(_package())).status == "saved"
    name = uuid.uuid4().hex
    for key in (f"inbox/{name}.zip", f"inbox-results/{name}.json"):
        bucket.put_object(Bucket=BUCKET, Key=key, Body=b"secret")

    for address in (
        f"inbox/{name}.zip",
        f"inbox-results/{name}.json",
        f"{name}.zip",
        f"{name}.json",
    ):
        assert (await reader.get(f"{_PUBLIC}/{address}")).status_code == 404, address


async def test_投递的文章存成草稿_没列出的占位名原样保留(
    store: DraftStore, author: httpx.AsyncClient
) -> None:
    package = _package(_BODY + "{{name}}\n")

    assert (await store.store(package)).status == "saved"

    assert (await _draft(author, post_id(package)))["bodyMarkdown"].endswith(")\n{{name}}\n")


async def test_重复投递_同包两次(
    store: DraftStore, author: httpx.AsyncClient, db_session: AsyncSession
) -> None:
    first = await store.store(_package())
    assert first.post_id
    await _save(author, first.post_id, title="作者改的")

    again = await store.store(_package())

    assert (again.status, again.post_id) == ("exists", first.post_id)
    assert (await _draft(author, first.post_id))["title"] == "作者改的"
    assert await _counts(db_session) == (1, 1)


async def test_重复投递_草稿和图片删掉后(store: DraftStore, author: httpx.AsyncClient) -> None:
    package = _package()
    assert (await store.store(package)).status == "saved"
    await _act(author, post_id(package), "delete")
    await _delete_image(author, media_id(_DATA))

    outcome = await store.store(package)

    assert (outcome.status, outcome.post_id) == ("saved", post_id(package, 1))
    body = (await _draft(author, post_id(package, 1)))["bodyMarkdown"]
    assert f"/media/{media_id(_DATA, 1).hex}-20x10.png" in body
    assert (await author.get(f"{_MEDIA}/{media_id(_DATA, 1)}/content")).status_code == 200


async def test_重复投递_删两次后(store: DraftStore, author: httpx.AsyncClient) -> None:
    package = _package()
    for n in range(2):
        assert (await store.store(package)).post_id == post_id(package, n)
        await _act(author, post_id(package, n), "delete")
        await _delete_image(author, media_id(_DATA, n))

    outcome = await store.store(package)

    assert (outcome.status, outcome.post_id) == ("saved", post_id(package, 2))
    body = (await _draft(author, post_id(package, 2)))["bodyMarkdown"]
    assert f"/media/{media_id(_DATA, 2).hex}-20x10.png" in body


async def test_重复投递_只删了图片(
    store: DraftStore, author: httpx.AsyncClient, db_session: AsyncSession
) -> None:
    package = _package()
    assert (await store.store(package)).status == "saved"
    before = await _draft(author, post_id(package))
    await _delete_image(author, media_id(_DATA))

    outcome = await store.store(package)

    _assert_rejected(outcome, "slug", "draft_image_deleted")
    assert outcome.message == "草稿里有图片已删，加 --replace 重存"
    assert await _draft(author, post_id(package)) == before
    assert await _counts(db_session) == (1, 1)


async def test_重复投递_图片已删且草稿改过(
    store: DraftStore, author: httpx.AsyncClient, db_session: AsyncSession
) -> None:
    package = _package()
    assert (await store.store(package)).status == "saved"
    await _save(author, post_id(package), title="作者改的")
    await _delete_image(author, media_id(_DATA))

    outcome = await store.store(package)

    assert (outcome.status, outcome.post_id) == ("exists", post_id(package))
    assert (await _draft(author, post_id(package)))["title"] == "作者改的"
    assert await _counts(db_session) == (1, 1)


async def test_重复投递_上传时恰好被删(
    store: DraftStore, author: httpx.AsyncClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    real = MediaService.upload
    asked: list[uuid.UUID] = []

    async def gone_once(self: MediaService, image_id: uuid.UUID, data: bytes) -> Any:
        asked.append(image_id)
        if len(asked) == 1:
            raise ConflictError("该编号已被使用", extra={"code": "id_in_use"})
        return await real(self, image_id, data)

    monkeypatch.setattr(MediaService, "upload", gone_once)

    outcome = await store.store(_package())

    assert outcome.status == "saved"
    assert asked == [media_id(_DATA), media_id(_DATA, 1)]
    body = (await _draft(author, post_id(_package())))["bodyMarkdown"]
    assert media_id(_DATA, 1).hex in body


async def test_重复投递_两个占位名同一内容(
    store: DraftStore, author: httpx.AsyncClient, db_session: AsyncSession
) -> None:
    package = _package("![一]({{a}})\n![二]({{b}})\n", {"a": _DATA, "b": _DATA})

    assert (await store.store(package)).status == "saved"

    url = f"/media/{media_id(_DATA).hex}-20x10.png"
    body = (await _draft(author, post_id(package)))["bodyMarkdown"]
    assert body == f"![一]({url})\n![二]({url})\n"
    assert await _counts(db_session) == (1, 1)


async def test_重复投递_处理中同一内容已被存好(
    store: DraftStore,
    author: httpx.AsyncClient,
    db_session: AsyncSession,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    real = store._upload
    others: list[Outcome] = []

    async def overtaken(data: bytes) -> str:
        monkeypatch.setattr(store, "_upload", real)
        others.append(await store.store(_package()))
        await _save(author, post_id(_package()), title="作者改的")
        return await real(data)

    monkeypatch.setattr(store, "_upload", overtaken)

    outcome = await store.store(_package())

    assert [other.status for other in others] == ["saved"]
    assert (outcome.status, outcome.post_id) == ("exists", post_id(_package()))
    assert (await _draft(author, post_id(_package())))["title"] == "作者改的"
    assert await _counts(db_session) == (1, 1)


@pytest.mark.parametrize("state", ["published", "unpublished", "old_address", "other_draft"])
async def test_地址被占用时不覆盖(
    state: str, store: DraftStore, author: httpx.AsyncClient, db_session: AsyncSession
) -> None:
    other = await _write(author)
    if state != "other_draft":
        await _act(author, other, "publish")
    if state == "unpublished":
        await _act(author, other, "unpublish")
    if state == "old_address":
        await _save(author, other, slug="moved")
        await _act(author, other, "publish")
    before = await _draft(author, other)
    counts = await _counts(db_session)

    outcome = await store.store(_package())

    _assert_rejected(outcome, "slug", "slug_taken")
    if state != "other_draft":
        assert outcome.message == "这个地址已被使用"
    else:
        assert "--replace" in outcome.message
    assert await _draft(author, other) == before
    assert await _counts(db_session) == counts


async def test_地址被占用时不覆盖_首尾空白(
    store: DraftStore, author: httpx.AsyncClient, db_session: AsyncSession
) -> None:
    other = await _write(author, slug=" hello ")
    before = await _draft(author, other)

    outcome = await store.store(_package())

    _assert_rejected(outcome, "slug", "slug_taken")
    assert await _draft(author, other) == before
    assert await _counts(db_session) == (1, 0)


@pytest.mark.parametrize("state", ["never_uploaded", "deleted"])
async def test_投递包必须完整且合格_手写的图片地址不存在或已删除(
    state: str, store: DraftStore, author: httpx.AsyncClient, db_session: AsyncSession
) -> None:
    if state == "deleted":
        image_id, url = await _upload(author, png(30, 10))
        await _delete_image(author, image_id)
    else:
        url = f"/media/{uuid.uuid4().hex}-30x10.png"
    counts = await _counts(db_session)

    outcome = await store.store(_package(f"{_BODY}![树]({url})\n"))

    _assert_rejected(outcome, "body", "missing_image")
    assert await _counts(db_session) == counts


async def test_重复投递_手写的图片地址后来删掉_已存过的仍是已存在(
    store: DraftStore, author: httpx.AsyncClient
) -> None:
    image_id, url = await _upload(author, png(30, 10))
    package = _package(f"{_BODY}![树]({url})\n")
    assert (await store.store(package)).status == "saved"
    await _save(author, post_id(package), title="作者改的")
    await _delete_image(author, image_id)

    outcome = await store.store(package)

    assert (outcome.status, outcome.post_id) == ("exists", post_id(package))


async def test_重复投递_没改过的草稿里手写的图片后来删掉(
    store: DraftStore, author: httpx.AsyncClient, db_session: AsyncSession
) -> None:
    image_id, url = await _upload(author, png(30, 10))
    package = _package(f"{_BODY}![树]({url})\n")
    assert (await store.store(package)).status == "saved"
    before = await _draft(author, post_id(package))
    await _delete_image(author, image_id)
    counts = await _counts(db_session)

    outcome = await store.store(package)

    _assert_rejected(outcome, "body", "missing_image")
    assert await _draft(author, post_id(package)) == before
    assert await _counts(db_session) == counts


def _pictures(count: int) -> Package:
    images = {f"p{i}": png(20 + i, 10) for i in range(count)}
    return _package("".join(f"![图]({{{{{name}}}}})\n" for name in images), images)


async def _stored_today(session: AsyncSession, count: int, size_bytes: int = 100) -> None:
    """Image rows, as if uploaded today."""
    session.add_all(
        Media(
            id=uuid.uuid4(),
            ext="png",
            width=1,
            height=1,
            size_bytes=size_bytes,
            created_at=_NOW,
            updated_at=_NOW,
        )
        for _ in range(count)
    )
    await session.commit()


async def test_用量上限_当天额度不够(store: DraftStore, db_session: AsyncSession) -> None:
    await _stored_today(db_session, 45)

    outcome = await store.store(_pictures(10))

    _assert_rejected(outcome, "images", "daily_limit")
    for part in ("还能传 5 张", "本包要 10 张", "00:00"):
        assert part in outcome.message
    assert await _counts(db_session) == (0, 45)


async def test_用量上限_总量不够(store: DraftStore, db_session: AsyncSession, bucket: Any) -> None:
    package = _pictures(2)
    first = len(clean_image(package.images[0].data).data)
    # room for the first picture, not for both
    await _stored_today(db_session, 1, TOTAL_LIMIT_BYTES - first)

    outcome = await store.store(package)

    _assert_rejected(outcome, "images", "storage_full")
    assert "2 GB" in outcome.message
    assert await _counts(db_session) == (0, 1)
    assert bucket.list_objects_v2(Bucket=BUCKET)["KeyCount"] == 0


async def test_用量上限_删过的图片换编号后也计入额度(
    store: DraftStore, author: httpx.AsyncClient, db_session: AsyncSession
) -> None:
    assert (await store.store(_package())).status == "saved"
    await _act(author, post_id(_package()), "delete")
    await _delete_image(author, media_id(_DATA))
    await _stored_today(db_session, 48)
    package = _package("![一]({{a}})\n![二]({{b}})\n", {"a": png(30, 10), "b": _DATA})

    outcome = await store.store(package)

    _assert_rejected(outcome, "images", "daily_limit")
    assert "本包要 2 张" in outcome.message
    assert await _counts(db_session) == (1, 49)


@pytest.mark.parametrize(
    ("error", "code"),
    [
        (TooManyRequestsError("今天已传满 50 张，明天 00:00 后恢复", 3600), "daily_limit"),
        (ConflictError("图片已用 2.00 GB", extra={"code": "storage_full"}), "storage_full"),
    ],
)
async def test_用量上限_检查之后额度被别人用掉(
    error: Exception,
    code: str,
    store: DraftStore,
    db_session: AsyncSession,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    async def refused(self: MediaService, image_id: uuid.UUID, data: bytes) -> Any:
        raise error

    monkeypatch.setattr(MediaService, "upload", refused)

    outcome = await store.store(_package())

    _assert_rejected(outcome, "images", code)
    assert outcome.message == str(error)
    assert await _counts(db_session) == (0, 0)


async def test_半途失败_数据库不可用时原样抛出(
    store: DraftStore, monkeypatch: pytest.MonkeyPatch
) -> None:
    error = OperationalError("select 1", None, Exception("gone"))

    async def broken(self: MediaService, image_id: uuid.UUID, data: bytes) -> Any:
        raise error

    monkeypatch.setattr(MediaService, "upload", broken)

    with pytest.raises(OperationalError) as raised:
        await store.store(_package())

    assert raised.value is error


@pytest.mark.parametrize("today", [0, 47])
async def test_半途失败_第三张写不进(
    today: int,
    store: DraftStore,
    reader: httpx.AsyncClient,
    app: FastAPI,
    db_session: AsyncSession,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """At 47 the retry has room for the one missing picture only: the two stored are reused."""
    await _stored_today(db_session, today)
    package = _pictures(3)
    storage = app.state.storage
    real = storage.put
    written: list[str] = []

    async def third_fails(key: str, data: bytes, content_type: str) -> None:
        if len(written) == 2:
            raise StorageUnavailable
        written.append(key)
        await real(key, data, content_type)

    monkeypatch.setattr(storage, "put", third_fails)

    with pytest.raises(StorageUnavailable):
        await store.store(package)

    assert await _counts(db_session) == (0, today + 2)
    for i, image in enumerate(package.images[:2]):
        name = f"{media_id(image.data).hex}-{20 + i}x10.png"
        assert (await reader.get(f"{_PUBLIC}/{name}")).status_code == 404

    monkeypatch.setattr(storage, "put", real)
    outcome = await store.store(package)

    assert outcome.status == "saved", outcome
    assert await _counts(db_session) == (1, today + 3)

"""A package stored as a draft: sending again adds nothing, and nothing already there is changed
but a draft nobody touched, which a package may ask to replace.

Real PostgreSQL; the bucket is moto's, behind an endpoint that does not resolve (design D26).
"""

from __future__ import annotations

import io
import json
import uuid
import zipfile
from collections.abc import AsyncIterator, Coroutine, Iterator
from datetime import UTC, datetime
from typing import Any

import boto3
import httpx
import pytest
from fastapi import FastAPI
from moto import mock_aws
from sqlalchemy import func, select, update
from sqlalchemy.exc import OperationalError
from sqlalchemy.ext.asyncio import AsyncSession

from app.content import repositories
from app.content.admin_schemas import CreateInput
from app.content.admin_service import AdminService
from app.content.inbox import service as inbox_service
from app.content.inbox.package import Package, PackageImage, media_id, post_id, read_package
from app.content.inbox.processor import process_inbox
from app.content.inbox.service import DraftStore, Outcome
from app.content.media.models import Media
from app.content.media.service import MediaService
from app.content.models import Post, PostStatus, PostWorkingCopy
from app.core.db.session import create_inbox_session_factory
from app.core.errors import ConflictError, TooManyRequestsError
from app.core.images import clean_image
from app.core.quota.limits import GUEST_IMAGE_BYTES, limits_for
from app.core.storage import StorageUnavailable
from tests.image_samples import png
from tests.integration.admin_client import (
    SITE,
    WRITER,
    add_writer,
    admin_client,
    build_app,
    open_writing_in,
    same_app_client,
)
from tests.integration.overlap import overlapped
from tests.integration.posts_factory import make_post
from tests.integration.test_agent_inbox import _key, _zip
from tests.unit.test_draft_package import manifest, pack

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
TOTAL_LIMIT_BYTES = limits_for(is_owner=True).image_bytes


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


def _package(
    body: str = _BODY, images: dict[str, bytes] | None = None, *, replace: bool = False
) -> Package:
    pictures = {"home": _DATA} if images is None else images
    return Package(
        slug="hello",
        title="你好",
        summary="一句话",
        body=body,
        images=tuple(
            PackageImage(name, f"{name}.png", data, len(clean_image(data).data))
            for name, data in pictures.items()
        ),
        replace=replace,
    )


def _next_version() -> Package:
    """What the robot sends after changing the body, asking to replace."""
    return _package(_BODY + "改过的一版\n", replace=True)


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


async def test_搜索与推荐只含已发布内容__机器人存的草稿发布后才有(
    app: FastAPI,
    store: DraftStore,
    bucket: Any,
    author: httpx.AsyncClient,
    reader: httpx.AsyncClient,
    db_session: AsyncSession,
) -> None:
    for slug in ("a", "b", "c"):
        await make_post(db_session, slug, published_at=_NOW, title="你好世界")

    async def found(path: str, **params: str) -> set[str]:
        response = await reader.get(path, params=params)
        assert response.status_code == 200, response.text
        return {item["slug"] for item in response.json()["items"]}

    bucket.put_object(Bucket=BUCKET, Key=_key("a"), Body=_zip(title="你好"))
    sessions = create_inbox_session_factory(app.state.session_factory)
    await process_inbox(app.state.storage, sessions, store)

    drafts = (await author.get(_POSTS)).json()["items"]
    assert [draft["title"] for draft in drafts] == ["你好"]
    assert await found("/api/v1/search", q="你好") == {"a", "b", "c"}
    assert await found("/api/v1/posts/a/related") == {"b", "c"}
    assert (await reader.get("/api/v1/posts/hello/related")).status_code == 404

    await _act(author, uuid.UUID(drafts[0]["id"]), "publish")

    assert await found("/api/v1/search", q="你好") == {"a", "b", "c", "hello"}
    assert await found("/api/v1/posts/a/related") == {"b", "c", "hello"}
    assert await found("/api/v1/posts/hello/related") == {"a", "b", "c"}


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


async def test_地址被占用时不覆盖_改稿时旧草稿还在(
    store: DraftStore, db_session: AsyncSession
) -> None:
    await _stored(store)
    before = await _rows(db_session)
    counts = await _counts(db_session)

    outcome = await store.store(_package(_BODY + "改过的一版\n"))

    _assert_rejected(outcome, "slug", "slug_taken")
    assert "--replace" in outcome.message
    assert await _rows(db_session) == before
    assert await _counts(db_session) == counts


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


async def _stored_today(
    session: AsyncSession, count: int, size_bytes: int = 100, *, user_id: str | None = None
) -> None:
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
            user_id=user_id,
        )
        for _ in range(count)
    )
    await session.commit()


async def test_用量上限_查额度时不再清理图片(
    store: DraftStore, monkeypatch: pytest.MonkeyPatch, db_session: AsyncSession
) -> None:
    """The size after cleaning was found when the package was read."""

    def cleaned(data: bytes) -> Any:
        raise AssertionError("the room check cleaned a picture")

    monkeypatch.setattr(inbox_service, "clean_image", cleaned, raising=False)

    outcome = await store.store(_package())

    assert outcome.status == "saved"
    assert await _counts(db_session) == (1, 1)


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


async def test_用量上限与半途失败__全站满了(
    store: DraftStore, db_session: AsyncSession, bucket: Any
) -> None:
    package = _package()
    # more than the others may now hold, which the site owner is not measured against; the
    # owner has 1 GB of their own two
    gib = 1024**3
    await _stored_today(db_session, GUEST_IMAGE_BYTES // gib + 1, gib, user_id=WRITER)
    await _stored_today(db_session, 1, gib)

    outcome = await store.store(package)

    assert outcome.status == "saved", outcome.message
    assert await _counts(db_session) == (1, 6)


async def test_每天新建草稿的上限__站长与代存(store: DraftStore, db_session: AsyncSession) -> None:
    db_session.add_all([PostWorkingCopy(created_at=_NOW) for _ in range(50)])
    await db_session.commit()

    outcome = await store.store(_package())

    assert outcome.status == "saved", outcome


async def test_用量上限_总量按清理后的大小算(store: DraftStore, db_session: AsyncSession) -> None:
    """A picture with a location in it is larger as sent than as it is stored."""
    picture = png(16, 8, exif=True)
    cleaned = len(clean_image(picture).data)
    assert cleaned < len(picture)
    manifest = {
        "version": 1,
        "slug": "hello",
        "title": "你好",
        "summary": "一句话",
        "images": {"home": "home.png"},
    }
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w") as archive:
        archive.writestr("manifest.json", json.dumps(manifest))
        archive.writestr("body.md", _BODY)
        archive.writestr("home.png", picture)
    # room for it as stored, not for it as sent
    await _stored_today(db_session, 1, TOTAL_LIMIT_BYTES - (cleaned + len(picture)) // 2)

    outcome = await store.store(read_package(buffer.getvalue()))

    assert outcome.status == "saved"
    assert await _counts(db_session) == (1, 2)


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


# Replacing a stored draft nobody touched. This is the only path that deletes content.


async def _copy(session: AsyncSession, draft_id: uuid.UUID) -> PostWorkingCopy | None:
    """The row as committed now, deleted or not."""
    row = await session.get(PostWorkingCopy, draft_id, populate_existing=True)
    if row is not None:
        session.expunge(row)
    await session.rollback()
    return row


async def _rows(session: AsyncSession) -> dict[uuid.UUID, tuple[Any, ...]]:
    """Every working copy, deleted ones too, with everything a write could change."""
    columns = (
        PostWorkingCopy.id,
        PostWorkingCopy.version,
        PostWorkingCopy.slug,
        PostWorkingCopy.title,
        PostWorkingCopy.summary,
        PostWorkingCopy.body_markdown,
        PostWorkingCopy.updated_at,
        PostWorkingCopy.deleted_at,
    )
    rows = (await session.execute(select(*columns))).all()
    await session.rollback()
    return {row.id: tuple(row) for row in rows}


def _assert_emptied(copy: PostWorkingCopy | None) -> None:
    assert copy is not None
    assert copy.deleted_at is not None
    assert (copy.slug, copy.title, copy.summary, copy.body_markdown) == ("", "", "", "")


async def _stored(store: DraftStore) -> uuid.UUID:
    outcome = await store.store(_package())
    assert outcome.status == "saved", outcome
    assert outcome.post_id
    return outcome.post_id


def _two_channel_ids() -> list[uuid.UUID]:
    return sorted(uuid.uuid5(uuid.NAMESPACE_URL, name) for name in ("一", "二"))


async def _channel_draft(author: httpx.AsyncClient, draft_id: uuid.UUID) -> None:
    """A second draft at the address, as the channel would have left it."""
    fields = {"slug": "hello", "title": "代存", "summary": "摘要", "bodyMarkdown": "正文"}
    response = await author.post(_POSTS, json={"id": str(draft_id)} | fields)
    assert response.status_code == 201, response.text


async def test_按要求替换_旧稿换新(
    store: DraftStore, author: httpx.AsyncClient, db_session: AsyncSession
) -> None:
    old = await _stored(store)
    content = await _draft(author, old)
    package = _next_version()

    outcome = await store.store(package)

    assert (outcome.status, outcome.post_id) == ("saved", post_id(package)), outcome
    _assert_emptied(await _copy(db_session, old))
    assert "改过的一版" in (await _draft(author, post_id(package)))["bodyMarkdown"]
    names = ("version", "slug", "title", "summary", "bodyMarkdown")
    late = await author.put(f"{_POSTS}/{old}", json={name: content[name] for name in names})
    assert (late.status_code, late.json()["code"]) == (404, "not_found")


async def test_按要求替换_同地址的几篇都没改过就一起换(
    store: DraftStore, author: httpx.AsyncClient, db_session: AsyncSession
) -> None:
    for draft_id in _two_channel_ids():
        await _channel_draft(author, draft_id)

    outcome = await store.store(_next_version())

    assert outcome.status == "saved", outcome
    for draft_id in _two_channel_ids():
        _assert_emptied(await _copy(db_session, draft_id))


@pytest.mark.parametrize("state", ["edited", "handwritten", "one_of_two_edited"])
async def test_按要求替换_改过或手写不换(
    state: str,
    store: DraftStore,
    author: httpx.AsyncClient,
    db_session: AsyncSession,
) -> None:
    if state == "edited":
        await _save(author, await _stored(store), title="作者改的")
    elif state == "handwritten":
        await _write(author)
    else:
        first, second = _two_channel_ids()
        await _channel_draft(author, first)
        await _channel_draft(author, second)
        await _save(author, second, title="作者改的")
    before = await _rows(db_session)
    counts = await _counts(db_session)

    outcome = await store.store(_next_version())

    _assert_rejected(outcome, "slug", "draft_changed")
    assert "没有覆盖" in outcome.message
    assert await _rows(db_session) == before
    assert await _counts(db_session) == counts


@pytest.mark.parametrize("state", ["published", "unpublished", "old_address"])
async def test_按要求替换_已发布含旧地址不换(
    state: str, store: DraftStore, author: httpx.AsyncClient, db_session: AsyncSession
) -> None:
    old = await _stored(store)
    await _act(author, old, "publish")
    if state == "unpublished":
        await _act(author, old, "unpublish")
    if state == "old_address":
        await _save(author, old, slug="moved")
        await _act(author, old, "publish")
    before = await _rows(db_session)
    counts = await _counts(db_session)

    outcome = await store.store(_next_version())

    _assert_rejected(outcome, "slug", "slug_taken")
    assert await _rows(db_session) == before
    assert await _counts(db_session) == counts


@pytest.mark.parametrize(
    "change", [{"title": "作者改的"}, {"slug": "moved"}], ids=["title", "address_only"]
)
async def test_按要求替换_存图时作者改了旧稿(
    change: dict[str, str],
    store: DraftStore,
    author: httpx.AsyncClient,
    db_session: AsyncSession,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    old = await _stored(store)
    real = store._upload
    saved: list[dict[uuid.UUID, tuple[Any, ...]]] = []

    async def meanwhile(data: bytes) -> str:
        await _save(author, old, **change)
        saved.append(await _rows(db_session))
        return await real(data)

    monkeypatch.setattr(store, "_upload", meanwhile)

    outcome = await store.store(_next_version())

    _assert_rejected(outcome, "slug", "draft_changed")
    assert "没有覆盖" in outcome.message
    assert await _rows(db_session) == saved[0]


@pytest.mark.parametrize("arrival", ["new_draft", "moved_here"])
async def test_按要求替换_存图时这个地址多了手写稿(
    arrival: str,
    store: DraftStore,
    author: httpx.AsyncClient,
    db_session: AsyncSession,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    await _stored(store)
    elsewhere = await _write(author, slug="other") if arrival == "moved_here" else None
    real = store._upload
    seen: list[dict[uuid.UUID, tuple[Any, ...]]] = []

    async def meanwhile(data: bytes) -> str:
        if elsewhere:
            await _save(author, elsewhere, slug="hello")
        else:
            await _write(author)
        seen.append(await _rows(db_session))
        return await real(data)

    monkeypatch.setattr(store, "_upload", meanwhile)

    outcome = await store.store(_next_version())

    _assert_rejected(outcome, "slug", "draft_changed")
    assert await _rows(db_session) == seen[0]


@pytest.mark.parametrize("failure", ["storage", "insert"])
async def test_按要求替换_中途失败旧稿还在(
    failure: str,
    store: DraftStore,
    app: FastAPI,
    author: httpx.AsyncClient,
    db_session: AsyncSession,
) -> None:
    old = await _stored(store)
    before = await _rows(db_session)
    package = _package(images={"home": png(30, 10)}, replace=True)
    error: Exception = StorageUnavailable()
    if failure == "insert":
        error = OperationalError("insert", None, Exception("gone"))

    async def broken(*args: object, **kwargs: object) -> None:
        raise error

    with pytest.MonkeyPatch.context() as patch:
        if failure == "storage":
            patch.setattr(app.state.storage, "put", broken)
        else:
            patch.setattr(repositories, "insert_working_copy", broken)
        with pytest.raises(type(error)):
            await store.store(package)

    assert await _rows(db_session) == before

    outcome = await store.store(package)

    assert outcome.status == "saved", outcome
    _assert_emptied(await _copy(db_session, old))
    listed = (await author.get(_POSTS)).json()["items"]
    assert [item["id"] for item in listed] == [str(post_id(package))]


async def test_按要求替换_任何时刻地址上都有稿(
    store: DraftStore,
    db_session: AsyncSession,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """What another connection sees just before the new draft goes in, and after it."""
    old = await _stored(store)
    real = repositories.insert_working_copy
    seen: list[PostWorkingCopy | None] = []

    async def watched(
        session: AsyncSession,
        draft_id: uuid.UUID,
        content: dict[str, str],
        *,
        owner_id: str | None,
    ) -> bool:
        await session.flush()
        seen.append(await _copy(db_session, old))
        return await real(session, draft_id, content, owner_id=owner_id)

    monkeypatch.setattr(repositories, "insert_working_copy", watched)

    assert (await store.store(_next_version())).status == "saved"

    assert seen[0] is not None
    assert seen[0].deleted_at is None
    assert seen[0].body_markdown


async def test_按要求替换_内容相同不换(store: DraftStore, db_session: AsyncSession) -> None:
    old = await _stored(store)
    before = await _rows(db_session)

    outcome = await store.store(_package(replace=True))

    assert (outcome.status, outcome.post_id) == ("exists", old)
    assert await _rows(db_session) == before


@pytest.mark.parametrize("state", ["untouched", "edited"])
async def test_按要求替换_新稿编号已存在(
    state: str,
    store: DraftStore,
    app: FastAPI,
    author: httpx.AsyncClient,
    db_session: AsyncSession,
) -> None:
    old, new = _two_channel_ids()
    await _channel_draft(author, old)
    await _channel_draft(author, new)
    if state == "edited":
        await _save(author, new, title="作者改的")
    before = await _rows(db_session)
    data = CreateInput(id=new, slug="hello", title="新", summary="新", body_markdown="新")

    async with app.state.session_factory() as session:
        replaced = await AdminService(
            session, public_site_url=SITE, owner_id=None, clock=app.state.clock
        ).replace_drafts(data, {old, new})

    assert replaced is False
    assert await _rows(db_session) == before


async def test_按要求替换_复核以锁住时的内容为准(
    app: FastAPI, author: httpx.AsyncClient, db_session: AsyncSession
) -> None:
    """A session that read the draft before the owner saved it must not judge what it read."""
    old, new = _two_channel_ids()
    await _channel_draft(author, old)
    data = CreateInput(id=new, slug="hello", title="新", summary="新", body_markdown="新")

    async with app.state.session_factory() as session:
        # kept: the session forgets an object nobody holds
        read_before = await session.get_one(PostWorkingCopy, old)
        assert read_before.version == 1
        await _save(author, old, title="作者改的")
        before = await _rows(db_session)
        with pytest.raises(ConflictError) as refused:
            await AdminService(
                session, public_site_url=SITE, owner_id=None, clock=app.state.clock
            ).replace_drafts(data, {old})

    assert refused.value.extra == {"code": "draft_changed"}
    assert await _rows(db_session) == before


async def test_按要求替换_有发布记录的稿不换_即使版本没变(
    store: DraftStore, app: FastAPI, db_session: AsyncSession
) -> None:
    """Publishing raises the version too; the post row alone must also be enough."""
    old = await _stored(store)
    db_session.add(
        Post(
            id=old,
            title="题",
            summary="摘",
            body_markdown="文",
            status=PostStatus.UNPUBLISHED,
            published_at=_NOW,
        )
    )
    await db_session.commit()
    before = await _rows(db_session)

    outcome = await store.store(_next_version())

    _assert_rejected(outcome, "slug", "draft_changed")
    assert await _rows(db_session) == before
    # and by itself inside the replacing transaction, without the check made before the uploads
    data = CreateInput(
        id=_two_channel_ids()[0], slug="hello", title="新", summary="新", body_markdown="新"
    )
    async with app.state.session_factory() as session:
        with pytest.raises(ConflictError):
            await AdminService(
                session, public_site_url=SITE, owner_id=None, clock=app.state.clock
            ).replace_drafts(data, {old})
    assert await _rows(db_session) == before


async def test_按要求替换_提交后重试(store: DraftStore, author: httpx.AsyncClient) -> None:
    await _stored(store)
    package = _next_version()
    assert (await store.store(package)).status == "saved"

    again = await store.store(package)

    assert (again.status, again.post_id) == ("exists", post_id(package))
    listed = (await author.get(_POSTS)).json()["items"]
    assert [item["id"] for item in listed] == [str(post_id(package))]


async def test_重复投递_只删了图片后替换(
    store: DraftStore, author: httpx.AsyncClient, db_session: AsyncSession
) -> None:
    old = await _stored(store)
    await _delete_image(author, media_id(_DATA))

    outcome = await store.store(_package(replace=True))

    assert (outcome.status, outcome.post_id) == ("saved", post_id(_package(), 1)), outcome
    _assert_emptied(await _copy(db_session, old))
    body = (await _draft(author, post_id(_package(), 1)))["bodyMarkdown"]
    assert media_id(_DATA, 1).hex in body
    assert (await author.get(f"{_MEDIA}/{media_id(_DATA, 1)}/content")).status_code == 200


# The owner writes while the replacement is under way: both transactions are open at once.


def _owner_request(
    action: str, author: httpx.AsyncClient, draft: dict[str, Any]
) -> Coroutine[Any, Any, httpx.Response]:
    address = f"{_POSTS}/{draft['id']}"
    if action in ("publish", "delete"):
        return author.post(f"{address}/{action}", json={"version": draft["version"]})
    names = ("version", "slug", "title", "summary", "bodyMarkdown")
    content = {name: draft[name] for name in names}
    change = {"slug": "moved"} if action == "slug" else {"title": "作者改的"}
    return author.put(address, json=content | change)


@pytest.mark.parametrize("action", ["save", "slug", "publish", "delete"])
async def test_按要求替换_作者先写_两个事务重叠(
    action: str,
    store: DraftStore,
    author: httpx.AsyncClient,
    reader: httpx.AsyncClient,
    db_session: AsyncSession,
) -> None:
    old = await _stored(store)
    draft = await _draft(author, old)
    package = _next_version()

    response, outcome = await overlapped(
        db_session, _owner_request(action, author, draft), store.store(package)
    )

    new = await _copy(db_session, post_id(package))
    if action == "delete":
        # the owner threw the old one away, which leaves nothing that may not be replaced
        assert response.status_code == 204, response.text
        assert outcome.status == "saved", outcome
        _assert_emptied(await _copy(db_session, old))
        assert new is not None
        assert new.deleted_at is None
        return
    assert response.status_code == 200, response.text
    _assert_rejected(outcome, "slug", "draft_changed")
    assert "没有覆盖" in outcome.message
    assert new is None
    kept = await _draft(author, old)
    assert kept == response.json()
    assert kept["bodyMarkdown"] == draft["bodyMarkdown"]
    if action == "publish":
        shown = await reader.get("/api/v1/posts/hello")
        assert shown.json()["bodyMarkdown"] == draft["bodyMarkdown"]


@pytest.mark.parametrize("action", ["save", "slug", "publish", "delete"])
async def test_按要求替换_替换先写_两个事务重叠(
    action: str,
    store: DraftStore,
    author: httpx.AsyncClient,
    reader: httpx.AsyncClient,
    db_session: AsyncSession,
) -> None:
    old = await _stored(store)
    draft = await _draft(author, old)
    package = _next_version()

    outcome, response = await overlapped(
        db_session, store.store(package), _owner_request(action, author, draft)
    )

    assert outcome.status == "saved", outcome
    if action == "delete":
        assert response.status_code == 204, response.text
    else:
        assert (response.status_code, response.json()["code"]) == (404, "not_found")
    _assert_emptied(await _copy(db_session, old))
    assert "改过的一版" in (await _draft(author, post_id(package)))["bodyMarkdown"]
    assert (await reader.get("/api/v1/posts/hello")).status_code == 404
    assert (await db_session.execute(select(func.count()).select_from(Post))).scalar_one() == 0


@pytest.mark.parametrize("edited", [0, 1])
async def test_按要求替换_两篇里一篇正被改_两个事务重叠(
    edited: int, store: DraftStore, author: httpx.AsyncClient, db_session: AsyncSession
) -> None:
    ids = _two_channel_ids()
    for draft_id in ids:
        await _channel_draft(author, draft_id)
    before = await _rows(db_session)
    draft = await _draft(author, ids[edited])

    response, outcome = await overlapped(
        db_session, _owner_request("save", author, draft), store.store(_next_version())
    )

    assert response.status_code == 200, response.text
    _assert_rejected(outcome, "slug", "draft_changed")
    after = await _rows(db_session)
    assert after.keys() == before.keys()
    assert after[ids[1 - edited]] == before[ids[1 - edited]]
    assert await _draft(author, ids[edited]) == response.json()


# Tags (add-post-tags): a package carries none, the owner adds them.


async def _tag(author: httpx.AsyncClient, draft_id: uuid.UUID, *tags: str) -> None:
    """A save that changes nothing but the tags."""
    draft = await _draft(author, draft_id)
    names = ("version", "slug", "title", "summary", "bodyMarkdown")
    content = {name: draft[name] for name in names} | {"tags": list(tags)}
    response = await author.put(f"{_POSTS}/{draft_id}", json=content)
    assert response.status_code == 200, response.text


async def test_投递的文章存成草稿_没有标签_作者加上后发布读者可见(
    store: DraftStore, author: httpx.AsyncClient, db_session: AsyncSession
) -> None:
    draft_id = await _stored(store)
    assert (await _draft(author, draft_id))["tags"] == []

    await _tag(author, draft_id, "示例")
    await _act(author, draft_id, "publish")

    tags = await db_session.scalar(select(Post.tags).where(Post.id == draft_id))
    assert tags == ["示例"]


async def test_按要求替换_只加过标签的稿不换(
    store: DraftStore, author: httpx.AsyncClient, db_session: AsyncSession
) -> None:
    old = await _stored(store)
    await _tag(author, old, "示例")
    before = await _rows(db_session)

    outcome = await store.store(_next_version())

    _assert_rejected(outcome, "slug", "draft_changed")
    assert await _rows(db_session) == before
    assert (await _draft(author, old))["tags"] == ["示例"]


@pytest.mark.parametrize("way", ["replaced", "deleted"])
async def test_按要求替换_换掉或删掉的旧稿不再带标签(
    way: str, store: DraftStore, author: httpx.AsyncClient, db_session: AsyncSession
) -> None:
    old = await _stored(store)
    # written into the row, so the draft stays one nobody touched
    await db_session.execute(
        update(PostWorkingCopy).where(PostWorkingCopy.id == old).values(tags=["示例"])
    )
    await db_session.commit()

    if way == "replaced":
        assert (await store.store(_next_version())).status == "saved"
    else:
        await _act(author, old, "delete")

    copy = await _copy(db_session, old)
    _assert_emptied(copy)
    assert copy is not None and copy.tags == []


def _sent(**changes: Any) -> Package:
    """Read from a zip, as the package arrives; `changes` go into the manifest."""
    return read_package(pack(manifest(**changes)))


async def test_稿件包可以带文章语言_带英文(store: DraftStore, author: httpx.AsyncClient) -> None:
    outcome = await store.store(_sent(language="en"))

    assert outcome.status == "saved", outcome
    assert outcome.post_id
    assert (await _draft(author, outcome.post_id))["language"] == "en"


async def test_稿件包可以带文章语言_旧写法(
    store: DraftStore, author: httpx.AsyncClient, db_session: AsyncSession
) -> None:
    first = await store.store(_sent())
    assert first.post_id

    again = await store.store(_sent())

    assert (again.status, again.post_id) == ("exists", first.post_id)
    assert (await _draft(author, first.post_id))["language"] == "zh"
    assert await _counts(db_session) == (1, 1)


async def test_稿件包可以带文章语言_只改语言再投递(
    store: DraftStore, author: httpx.AsyncClient, db_session: AsyncSession
) -> None:
    first = await store.store(_sent())
    assert first.post_id

    outcome = await store.store(_sent(language="en", replace=True))

    assert outcome.status == "saved", outcome
    assert outcome.post_id
    assert outcome.post_id != first.post_id
    _assert_emptied(await _copy(db_session, first.post_id))
    assert (await _draft(author, outcome.post_id))["language"] == "en"


async def test_按要求替换没人改过的代存草稿_作者只改过语言(
    store: DraftStore, author: httpx.AsyncClient, db_session: AsyncSession
) -> None:
    old = await _stored(store)
    await _save(author, old, language="en")
    before = await _rows(db_session)
    counts = await _counts(db_session)

    outcome = await store.store(_next_version())

    _assert_rejected(outcome, "slug", "draft_changed")
    assert "没有覆盖" in outcome.message
    assert await _rows(db_session) == before
    assert await _counts(db_session) == counts
    assert (await _draft(author, old))["language"] == "en"


# Another writer's posts are not the channel's concern (add-post-ownership).


async def _writers_draft(app: FastAPI, draft_id: uuid.UUID) -> None:
    """A draft of an invited writer, at the address of the package."""
    open_writing_in(app)
    data = CreateInput(
        id=draft_id, slug="hello", title="甲的", summary="摘要", body_markdown="正文"
    )
    async with app.state.session_factory() as session:
        await add_writer(session, WRITER)  # only a listed writer can write
        await AdminService(
            session, public_site_url=SITE, owner_id=WRITER, clock=app.state.clock
        ).create(data)


async def _owner_of(session: AsyncSession, draft_id: uuid.UUID) -> str | None:
    copy = await _copy(session, draft_id)
    assert copy is not None
    return copy.user_id


async def test_代存只涉及站长名下的内容__投递不替换名单作者的草稿(
    store: DraftStore, app: FastAPI, db_session: AsyncSession
) -> None:
    """别的作者有同地址的草稿."""
    theirs = _two_channel_ids()[0]
    await _writers_draft(app, theirs)
    before = (await _rows(db_session))[theirs]
    package = _next_version()

    outcome = await store.store(package)

    assert (outcome.status, outcome.post_id) == ("saved", post_id(package)), outcome
    assert (await _rows(db_session))[theirs] == before
    assert await _owner_of(db_session, theirs) == WRITER
    assert await _owner_of(db_session, post_id(package)) is None


async def test_代存只涉及站长名下的内容__别人占了投递编号(
    store: DraftStore, app: FastAPI, db_session: AsyncSession
) -> None:
    package = _package()
    theirs = post_id(package, 0)
    await _writers_draft(app, theirs)
    before = (await _rows(db_session))[theirs]

    outcome = await store.store(package)

    assert (outcome.status, outcome.post_id) == ("saved", post_id(package, 1)), outcome
    assert (await _rows(db_session))[theirs] == before
    assert await _owner_of(db_session, post_id(package, 1)) is None


async def test_代存的草稿不进审核__代存后发布(
    store: DraftStore, app: FastAPI, author: httpx.AsyncClient, db_session: AsyncSession
) -> None:
    theirs = uuid.uuid4()
    await _writers_draft(app, theirs)
    async with same_app_client(app, sub=WRITER) as writer:
        handed_in = await writer.post(f"{_POSTS}/{theirs}/submit", json={"version": 1})
        assert handed_in.status_code == 200, handed_in.text
    stored = await _stored(store)
    assert await _owner_of(db_session, stored) is None

    waiting = (await author.get("/api/v1/admin/reviews")).json()

    assert ([item["title"] for item in waiting["items"]], waiting["total"]) == (["甲的"], 1)
    await _act(author, stored, "publish")
    assert (await _draft(author, stored))["status"] == "published"


async def test_代存的草稿不进审核__作者碰不到代存草稿(
    store: DraftStore, app: FastAPI, db_session: AsyncSession
) -> None:
    await add_writer(db_session, WRITER)
    open_writing_in(app)
    stored = await _stored(store)
    before = await _rows(db_session)

    async with same_app_client(app, sub=WRITER) as writer:
        theirs, missing = [
            await writer.post(f"{_POSTS}/{draft_id}/submit", json={"version": 1})
            for draft_id in (stored, uuid.uuid4())
        ]

    assert (theirs.status_code, missing.status_code) == (404, 404)
    assert theirs.content == missing.content
    assert await _rows(db_session) == before

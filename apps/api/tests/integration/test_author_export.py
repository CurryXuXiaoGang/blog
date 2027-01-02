"""Export: a writer takes what they wrote with them, and nothing of anyone else's.

Real PostgreSQL; the bucket is moto's, behind an endpoint that does not resolve.
"""

from __future__ import annotations

import asyncio
import hashlib
import io
import json
import uuid
import zipfile
from collections.abc import AsyncGenerator, AsyncIterator, Awaitable, Callable, Iterator
from contextlib import asynccontextmanager
from datetime import UTC, datetime, timedelta
from typing import Any

import boto3
import httpx
import pytest
from fastapi import FastAPI
from moto import mock_aws
from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncSession
from starlette.types import Message, Receive, Scope, Send

from app.content.author_data import export, repositories, service
from app.content.authors.models import AuthorProfile
from app.content.models import Post, PostSlug, PostStatus, PostWorkingCopy
from app.content.review.models import PostReview
from app.core.errors import TooManyRequestsError
from app.core.quota import ByteBudget
from app.core.storage import StorageUnavailable
from app.core.writers import AuthorAccount, WritingStop, stop_writing
from tests.image_samples import png
from tests.integration.admin_client import (
    AUTHOR,
    STRANGER,
    WRITER,
    WRITER_B,
    add_writer,
    admin_client,
    build_app,
    publish_as_owner_approved,
    same_app_client,
    token,
)
from tests.integration.author_content import (
    AT,
    BIO,
    PEN_NAME,
    add_reviews,
    image_row,
    seed_others,
    seed_writer,
    stored_rows,
    working_copy,
)
from tests.integration.posts_factory import make_post, make_profile

ENDPOINT = "http://s3.invalid"
BUCKET = "curryxu-media-test"
_ADMIN = "/api/v1/admin"
_STATUS = f"{_ADMIN}/my-data"
_EXPORT = f"{_STATUS}/export"


@pytest.fixture
def bucket() -> Iterator[Any]:
    with mock_aws():
        client = boto3.session.Session().client(
            "s3", region_name="ap-southeast-1", endpoint_url=ENDPOINT
        )
        client.create_bucket(
            Bucket=BUCKET, CreateBucketConfiguration={"LocationConstraint": "ap-southeast-1"}
        )
        yield client


@pytest.fixture
def app(postgres_url: str, bucket: Any, monkeypatch: pytest.MonkeyPatch) -> FastAPI:
    async def never(*_: object) -> None:
        return

    monkeypatch.setattr("app.main.run_sweep", never)
    return build_app(postgres_url, media_bucket=BUCKET, s3_endpoint_url=ENDPOINT, open_writing=True)


@pytest.fixture
async def writer(
    app: FastAPI, postgres_url: str, db_session: AsyncSession
) -> AsyncIterator[httpx.AsyncClient]:
    await seed_writer(db_session)
    async with admin_client(postgres_url, app=app, sub=WRITER) as client:
        yield client


async def _create(client: httpx.AsyncClient, slug: str, body: str) -> str:
    post_id = str(uuid.uuid4())
    content = {
        "id": post_id,
        "slug": slug,
        "title": f"标题 {slug}",
        "summary": '摘要: "引号"',
        "bodyMarkdown": body,
        "tags": ["林一的标签"],
        "language": "en",
    }
    response = await client.post(f"{_ADMIN}/posts", json=content)
    assert response.status_code == 201, response.text
    return post_id


async def _upload(client: httpx.AsyncClient, width: int = 4) -> dict[str, Any]:
    response = await client.put(
        f"{_ADMIN}/media/{uuid.uuid4()}",
        content=png(width, 3),
        headers={"Content-Type": "application/octet-stream"},
    )
    assert response.status_code == 201, response.text
    image: dict[str, Any] = response.json()
    return image


def _file_name(image: dict[str, Any]) -> str:
    return f"images/{uuid.UUID(image['id']).hex}.png"


def _key(image: dict[str, Any]) -> str:
    return f"media/{uuid.UUID(image['id']).hex}.png"


async def _download(client: httpx.AsyncClient) -> dict[str, bytes]:
    response = await client.get(_EXPORT)
    assert response.status_code == 200, response.text
    assert response.headers["content-type"] == "application/zip"
    assert response.headers["content-disposition"] == 'attachment; filename="my-blog-content.zip"'
    assert response.headers["cache-control"] == "private, no-store"
    with zipfile.ZipFile(io.BytesIO(response.content)) as archive:
        assert archive.testzip() is None
        assert {entry.compress_type for entry in archive.infolist()} <= {zipfile.ZIP_STORED}
        assert len(archive.namelist()) == len(set(archive.namelist()))
        return {name: archive.read(name) for name in archive.namelist()}


async def _started_at(session: AsyncSession) -> str:
    """When the writer started, as the export writes it."""
    at = (
        await session.scalars(
            select(AuthorAccount.created_at).where(AuthorAccount.user_id == WRITER)
        )
    ).one()
    await session.rollback()
    return at.astimezone(UTC).isoformat()


def _parsed(document: bytes) -> tuple[dict[str, Any], str]:
    head, body = document.decode().removeprefix("---\n").split("\n---\n\n", 1)
    pairs = (line.split(": ", 1) for line in head.split("\n"))
    return {key: json.loads(value) for key, value in pairs}, body


async def test_导出自己的内容__导出内容(
    app: FastAPI, writer: httpx.AsyncClient, db_session: AsyncSession, bucket: Any
) -> None:
    await seed_others(db_session)
    image, gone = await _upload(writer), await _upload(writer)
    assert (await writer.post(f"{_ADMIN}/media/{gone['id']}/delete")).status_code == 204
    draft = await _create(writer, "not-yet", "草稿正文")
    dropped = await _create(writer, "dropped", "删掉的草稿")
    response = await writer.post(f"{_ADMIN}/posts/{dropped}/delete", json={"version": 1})
    assert response.is_success, response.text
    live = await _create(writer, "hello", f"线上版 ![图]({image['url']})")
    await publish_as_owner_approved(app, writer, live)
    edit = {"slug": "hello", "title": "改后标题", "summary": "改后摘要", "bodyMarkdown": "修改版"}
    saved = await writer.put(f"{_ADMIN}/posts/{live}", json={"version": 2, **edit})
    assert saved.status_code == 200, saved.text
    # published and not edited since: no file of changes
    same = await _create(writer, "same", "没改过")
    await publish_as_owner_approved(app, writer, same)

    files = await _download(writer)

    assert set(files) == {
        "posts/hello.md",
        "posts/hello.changes.md",
        "posts/same.md",
        f"drafts/{draft}.md",
        _file_name(image),
        "profile.json",
    }
    head, body = _parsed(files["posts/hello.md"])
    assert body == f"线上版 ![图]({image['url']})"
    assert head.pop("publishedAt") and head.pop("updatedAt")
    assert head == {
        "title": "标题 hello",
        "summary": '摘要: "引号"',
        "slug": "hello",
        "tags": ["林一的标签"],
        "language": "en",
        "status": "published",
    }
    changed, body = _parsed(files["posts/hello.changes.md"])
    assert (changed["title"], changed["summary"], body) == ("改后标题", "改后摘要", "修改版")
    head, body = _parsed(files[f"drafts/{draft}.md"])
    assert (head["slug"], head["status"], head["publishedAt"], body) == (
        "not-yet",
        "draft",
        None,
        "草稿正文",
    )
    stored = bucket.get_object(Bucket=BUCKET, Key=_key(image))["Body"].read()
    assert files[_file_name(image)] == stored
    assert json.loads(files["profile.json"]) == {
        "handle": "linyi",
        "name": PEN_NAME,
        "bio": BIO,
        "proposedName": None,
        "proposedBio": None,
        "proposedAt": None,
        "proposalReason": None,
        "startedAt": await _started_at(db_session),
        "guidelinesVersion": None,
        "stoppedAt": None,
    }


async def test_导出自己的内容__导出内容_站长只有归属为空的(
    app: FastAPI, writer: httpx.AsyncClient, db_session: AsyncSession, bucket: Any
) -> None:
    await seed_others(db_session)
    for marker in ("removed", "departed"):
        await make_post(db_session, f"{marker}-post", published_at=AT, user_id=marker)
        db_session.add_all([image_row(marker), working_copy(marker)])
    await db_session.commit()
    await _upload(writer)
    await _create(writer, "linyi-draft", "林一的正文")
    rows = await stored_rows(db_session)
    for row in rows["media"]:
        bucket.put_object(
            Bucket=BUCKET, Key=f"media/{row['id'].hex}.png", Body=b"x" * row["size_bytes"]
        )
    drafts = {
        f"drafts/{row['id']}.md"
        for row in rows["post_working_copies"]
        if row["user_id"] is None and row["deleted_at"] is None
    }
    images = {
        f"images/{row['id'].hex}.png"
        for row in rows["media"]
        if row["user_id"] is None and row["deleted_at"] is None
    }
    assert drafts and images

    async with same_app_client(app, sub=AUTHOR) as owner:
        status = await owner.get(_STATUS)
        files = await _download(owner)

    assert status.json() == {
        "isOwner": True,
        "retryAfterSeconds": 0,
        "imagesAvailable": True,
        "downloadSpent": False,
        "stoppedAt": None,
        "openWriting": True,
    }
    assert set(files) == {
        "posts/curry-live.md",
        "posts/curry-off.md",
        "profile.json",
        *drafts,
        *images,
    }
    assert _parsed(files["posts/curry-off.md"])[0]["status"] == "unpublished"
    assert json.loads(files["profile.json"])["handle"] == "curry"


# sha256 of the ZIP below, taken before the export learnt anything about reviews
_OWNER_ZIP = "ac64ae1df6281ec657e31a5b19ae68ea6d61b845614a0ee6c81202a9f7270d29"


async def test_导出自己的内容__站长的导出不变(
    app: FastAPI, writer: httpx.AsyncClient, db_session: AsyncSession, bucket: Any
) -> None:
    # every id and time that goes into the file is fixed, so the bytes can be too
    await make_profile(db_session, "curry", "curry", user_id=None, bio="简介")
    for number, (slug, status) in enumerate(
        (("live", PostStatus.PUBLISHED), ("off", PostStatus.UNPUBLISHED)), start=1
    ):
        post_id = uuid.UUID(int=number)
        db_session.add(
            Post(
                id=post_id,
                title=slug,
                summary="摘要",
                body_markdown="正文",
                tags=["标签"],
                tag_keys=["标签"],
                language="en",
                status=status,
                published_at=AT,
                updated_at=AT,
                user_id=None,
            )
        )
        await db_session.flush()
        db_session.add(PostSlug(slug=slug, post_id=post_id, is_current=True))
    # an edit of the first post not yet published, and a draft
    db_session.add_all(
        [
            working_copy(None, id=uuid.UUID(int=1), updated_at=AT),
            working_copy(None, id=uuid.UUID(int=3), updated_at=AT),
        ]
    )
    image = image_row(None)
    image.id = uuid.UUID(int=4)
    db_session.add(image)
    await db_session.commit()
    bucket.put_object(Bucket=BUCKET, Key=f"media/{image.id.hex}.png", Body=b"x" * 10)
    # a writer's reviews are there too
    await add_reviews(db_session, WRITER)
    app.state.clock = lambda: datetime(2026, 12, 2, 10, tzinfo=UTC)

    async with same_app_client(app, sub=AUTHOR) as owner:
        response = await owner.get(_EXPORT)

    assert response.status_code == 200, response.text
    with zipfile.ZipFile(io.BytesIO(response.content)) as archive:
        assert archive.namelist() == [
            "posts/live.md",
            "posts/live.changes.md",
            "posts/off.md",
            f"drafts/{uuid.UUID(int=3)}.md",
            "profile.json",
            f"images/{image.id.hex}.png",
        ]
    assert hashlib.sha256(response.content).hexdigest() == _OWNER_ZIP


_REASON = '请注明出处\n他说："不行"\n---\nreviewState: "pending"\n---\n\n完'


def _review(copy: PostWorkingCopy, writer: str, *, reason: str | None = None) -> PostReview:
    """Waiting, or with a reason returned."""
    return PostReview(
        post_id=copy.id,
        user_id=writer,
        submission_id=uuid.uuid4(),
        state="returned" if reason else "pending",
        version=copy.version,
        submitted_at=AT,
        reason=reason,
    )


async def test_导出自己的内容__导出审核中的内容(
    writer: httpx.AsyncClient, db_session: AsyncSession
) -> None:
    await seed_others(db_session)
    # published with an edit that waits; taken offline by the owner, not edited since
    edited = await make_post(db_session, "edited", published_at=AT, body="线上版", user_id=WRITER)
    taken = await make_post(
        db_session,
        "taken",
        status="unpublished",
        published_at=AT,
        body="下线的",
        user_id=WRITER,
    )
    edit = working_copy(WRITER, id=edited.id)
    same = working_copy(WRITER, id=taken.id)
    same.slug, same.title, same.body_markdown = "taken", taken.title, taken.body_markdown
    same.summary, same.tags, same.language = taken.summary, taken.tags, taken.language
    returned, plain = working_copy(WRITER), working_copy(WRITER)
    db_session.add_all([edit, same, returned, plain])
    await db_session.flush()
    reviews = [
        _review(edit, WRITER),
        _review(same, WRITER, reason="下线原因"),
        _review(returned, WRITER, reason=_REASON),
    ]
    db_session.add_all(reviews)
    await db_session.execute(
        update(AuthorProfile)
        .where(AuthorProfile.user_id == WRITER)
        .values(proposed_name="林二", proposed_bio="新简介", proposed_at=AT)
    )
    await db_session.commit()
    submissions = [review.submission_id for review in reviews]

    response = await writer.get(_EXPORT)

    assert response.status_code == 200, response.text
    with zipfile.ZipFile(io.BytesIO(response.content)) as archive:
        files = {name: archive.read(name) for name in archive.namelist()}
    assert set(files) == {
        "posts/edited.md",
        "posts/edited.changes.md",
        "posts/taken.md",
        f"drafts/{returned.id}.md",
        f"drafts/{plain.id}.md",
        "profile.json",
    }
    at = "2026-12-01T00:00:00+00:00"
    waiting = {"reviewState": "pending", "submittedAt": at}

    def review_of(name: str) -> dict[str, Any]:
        head = _parsed(files[name])[0]
        keys = list(head)
        # after what the head had before
        assert keys[7] == "updatedAt", keys
        return {key: head[key] for key in keys[8:]}

    assert review_of("posts/edited.changes.md") == waiting
    assert review_of("posts/edited.md") == {}
    assert review_of("posts/taken.md") == {
        "reviewState": "returned",
        "submittedAt": at,
        "reviewReason": "下线原因",
    }
    assert "posts/taken.changes.md" not in files
    assert review_of(f"drafts/{returned.id}.md") == {
        "reviewState": "returned",
        "submittedAt": at,
        "reviewReason": _REASON,
    }
    assert _parsed(files[f"drafts/{returned.id}.md"])[1] == "正文"
    assert review_of(f"drafts/{plain.id}.md") == {}
    assert json.loads(files["profile.json"]) == {
        "handle": "linyi",
        "name": PEN_NAME,
        "bio": BIO,
        "proposedName": "林二",
        "proposedBio": "新简介",
        "proposedAt": at,
        "proposalReason": None,
        "startedAt": await _started_at(db_session),
        "guidelinesVersion": None,
        "stoppedAt": None,
    }
    # stored, not compressed: the bytes of the ZIP hold every name and text as it is
    for internal in [WRITER, WRITER_B, *map(str, submissions), *(s.hex for s in submissions)]:
        assert internal.encode() not in response.content


async def test_导出自己的内容__导出审核中的内容_资料被退回(
    writer: httpx.AsyncClient, db_session: AsyncSession
) -> None:
    await db_session.execute(
        update(AuthorProfile)
        .where(AuthorProfile.user_id == WRITER)
        .values(proposed_name="林二", proposed_bio="", proposal_reason=_REASON)
    )
    await db_session.commit()

    profile = json.loads((await _download(writer))["profile.json"])

    assert profile == {
        "handle": "linyi",
        "name": PEN_NAME,
        "bio": BIO,
        "proposedName": "林二",
        "proposedBio": "",
        "proposedAt": None,
        "proposalReason": _REASON,
        "startedAt": await _started_at(db_session),
        "guidelinesVersion": None,
        "stoppedAt": None,
    }


async def test_导出自己的内容__导出审核中的内容_被停写且没有两步验证标记(
    app: FastAPI, writer: httpx.AsyncClient, db_session: AsyncSession
) -> None:
    await add_reviews(db_session, WRITER)
    await db_session.execute(
        update(AuthorProfile)
        .where(AuthorProfile.user_id == WRITER)
        .values(proposed_name="林二", proposed_bio="新简介", proposed_at=AT)
    )
    await db_session.execute(
        update(AuthorAccount)
        .where(AuthorAccount.user_id == WRITER)
        .values(created_at=AT, guidelines_version="2027-01-02")
    )
    stopped_at = datetime(2026, 12, 3, 4, 5, 6, tzinfo=UTC)
    assert await stop_writing(db_session, WRITER, stopped_at) == stopped_at
    await db_session.commit()
    submissions = (await db_session.scalars(select(PostReview.submission_id))).all()
    assert len(submissions) == 2
    cookie = {"Cookie": f"cx_access={token(sub=WRITER, mfa=False)}"}

    async with same_app_client(app, sub=None) as client:
        response = await client.get(_EXPORT, headers=cookie)

    assert response.status_code == 200, response.text
    with zipfile.ZipFile(io.BytesIO(response.content)) as archive:
        files = {name: archive.read(name) for name in archive.namelist()}
    at = "2026-12-01T00:00:00+00:00"
    assert json.loads(files["profile.json"]) == {
        "handle": "linyi",
        "name": PEN_NAME,
        "bio": BIO,
        "proposedName": "林二",
        "proposedBio": "新简介",
        "proposedAt": at,
        "proposalReason": None,
        "startedAt": at,
        "guidelinesVersion": "2027-01-02",
        "stoppedAt": "2026-12-03T04:05:06+00:00",
    }
    heads = [_parsed(text)[0] for name, text in files.items() if name.startswith("drafts/")]
    reviews = {
        head["reviewState"]: (head["submittedAt"], head.get("reviewReason")) for head in heads
    }
    assert reviews == {"pending": (at, None), "returned": (at, "请注明出处")}
    for internal in [WRITER, *map(str, submissions), *(s.hex for s in submissions)]:
        assert internal.encode() not in response.content


async def test_导出自己的内容__导出内容_没有内容时只含资料(writer: httpx.AsyncClient) -> None:
    status = await writer.get(_STATUS)

    assert status.json() == {
        "isOwner": False,
        "retryAfterSeconds": 0,
        "imagesAvailable": True,
        "downloadSpent": False,
        "stoppedAt": None,
        "openWriting": True,
    }
    assert set(await _download(writer)) == {"profile.json"}


@pytest.mark.parametrize("stopped", [False, True], ids=["没停写", "停写"])
@pytest.mark.parametrize("open_writing", [True, False], ids=["开着", "关着"])
async def test_退出页写清楚后果__我的数据给出停写时间与写作是否开放(
    app: FastAPI,
    writer: httpx.AsyncClient,
    db_session: AsyncSession,
    open_writing: bool,
    stopped: bool,
) -> None:
    if stopped:
        db_session.add(WritingStop(user_id=WRITER, stopped_at=datetime(2026, 12, 1, 2, tzinfo=UTC)))
        await db_session.commit()
    app.state.settings.open_writing_enabled = open_writing

    status = (await writer.get(_STATUS)).json()

    assert status["openWriting"] is open_writing
    if stopped:
        assert datetime.fromisoformat(status["stoppedAt"]) == datetime(2026, 12, 1, 2, tzinfo=UTC)
    else:
        assert status["stoppedAt"] is None


async def test_导出自己的内容__超过次数与未登录(app: FastAPI, writer: httpx.AsyncClient) -> None:
    app.state.settings.open_writing_enabled = False  # as a stranger is told then
    now = datetime(2026, 12, 1, 10, tzinfo=UTC)
    # 15 minutes apart, so that each one is a new export
    for minutes in (0, 15, 30):
        app.state.clock = lambda minutes=minutes: now + timedelta(minutes=minutes)
        await _download(writer)
    app.state.clock = lambda: now + timedelta(hours=1)

    refused = await writer.get(_EXPORT)

    assert refused.status_code == 429, refused.text
    assert refused.json()["retryAfterSeconds"] == 23 * 3600
    assert refused.headers["retry-after"] == str(23 * 3600)
    assert (await writer.get(_STATUS)).json()["retryAfterSeconds"] == 23 * 3600
    # each account has its own count
    async with same_app_client(app, sub=AUTHOR) as owner:
        await _download(owner)
    async with same_app_client(app, sub=None) as nobody:
        for address in (_STATUS, _EXPORT):
            assert (await nobody.get(address)).status_code == 401
            stranger = await nobody.get(
                address, headers={"Cookie": f"cx_access={token(sub=STRANGER)}"}
            )
            assert (stranger.status_code, stranger.json()["code"]) == (403, "not_author")
    app.state.clock = lambda: now + timedelta(hours=24)
    await _download(writer)


@pytest.mark.parametrize("failure", ["存储不可用", "对象缺失"])
async def test_导出自己的内容__图片存储故障(
    app: FastAPI,
    writer: httpx.AsyncClient,
    bucket: Any,
    monkeypatch: pytest.MonkeyPatch,
    failure: str,
) -> None:
    image = await _upload(writer)

    async def unavailable(*_: str) -> None:
        raise StorageUnavailable

    with monkeypatch.context() as broken:
        if failure == "对象缺失":
            original = bucket.get_object(Bucket=BUCKET, Key=_key(image))["Body"].read()
            bucket.delete_object(Bucket=BUCKET, Key=_key(image))
        else:
            broken.setattr(app.state.storage, "get", unavailable)
            broken.setattr(app.state.storage, "exists", unavailable)
        for _ in range(4):
            response = await writer.get(_EXPORT)
            assert response.status_code == 503, response.text
            assert response.json()["code"] == "storage_unavailable"
        status = await writer.get(_STATUS)
        assert status.json() == {
            "isOwner": False,
            "retryAfterSeconds": 0,
            "imagesAvailable": False,
            "downloadSpent": False,
            "stoppedAt": None,
            "openWriting": True,
        }
    if failure == "对象缺失":
        bucket.put_object(Bucket=BUCKET, Key=_key(image), Body=original)

    # none of the failures was counted
    now = app.state.clock()
    for minutes in (0, 15, 30):
        app.state.clock = lambda minutes=minutes: now + timedelta(minutes=minutes)
        await _download(writer)
    assert app.state.export_memory.used == 0


async def _raw_export(
    app: FastAPI,
    sent: list[Message],
    *,
    lost_after: int | None = None,
    stall: Callable[[Message], Awaitable[object]] | None = None,
) -> None:
    """The export as the server sees it sent; with `lost_after`, the connection breaks then."""
    scope: Scope = {
        "type": "http",
        "asgi": {"version": "3.0", "spec_version": "2.4"},
        "http_version": "1.1",
        "method": "GET",
        "scheme": "http",
        "path": _EXPORT,
        "raw_path": _EXPORT.encode(),
        "query_string": b"",
        "root_path": "",
        "headers": [(b"host", b"test"), (b"cookie", f"cx_access={token(sub=WRITER)}".encode())],
        "server": ("test", 80),
        "client": ("127.0.0.1", 1),
    }

    async def receive() -> Message:
        return {"type": "http.request", "body": b""}

    async def send(message: Message) -> None:
        if lost_after is not None and len(sent) >= lost_after:
            raise OSError("connection lost")
        if stall is not None:
            await stall(message)
        sent.append(message)

    receiving: Receive = receive
    sending: Send = send
    await app(scope, receiving, sending)


async def test_导出自己的内容__图片存储故障_中途缺失时中断(
    app: FastAPI, writer: httpx.AsyncClient, bucket: Any
) -> None:
    images = [await _upload(writer, 4), await _upload(writer, 5)]
    # the second in the order of the export, so that the probe of the first succeeds
    later = max(images, key=lambda image: uuid.UUID(image["id"]))
    bucket.delete_object(Bucket=BUCKET, Key=_key(later))
    sent: list[Message] = []

    with pytest.raises(Exception, match="export interrupted"):
        await _raw_export(app, sent)

    assert sent[0]["status"] == 200
    assert all(message["more_body"] for message in sent[1:])
    received = b"".join(message["body"] for message in sent[1:])
    assert received
    with pytest.raises(zipfile.BadZipFile):
        zipfile.ZipFile(io.BytesIO(received))
    assert app.state.export_memory.used == 0


async def test_导出自己的内容__导出内容_连接断开时归还内存额度(
    app: FastAPI, writer: httpx.AsyncClient
) -> None:
    await _upload(writer)
    whole: list[Message] = []
    await _raw_export(app, whole)
    image_at = next(i for i, m in enumerate(whole) if m.get("body", b"").startswith(b"\x89PNG"))

    # held here so that nothing but the response itself can give the budget back
    with pytest.raises(BaseException) as lost:
        await _raw_export(app, [], lost_after=image_at)

    assert lost.value is not None
    assert app.state.export_memory.used == 0


async def test_导出自己的内容__导出内容_只含调用者的行(
    app: FastAPI, writer: httpx.AsyncClient, db_session: AsyncSession, bucket: Any
) -> None:
    await seed_others(db_session)
    await _create(writer, "mine", "正文")
    rows = await stored_rows(db_session)
    for row in rows["media"]:
        bucket.put_object(
            Bucket=BUCKET, Key=f"media/{row['id'].hex}.png", Body=b"x" * row["size_bytes"]
        )

    async with same_app_client(app, sub=WRITER_B) as other:
        files = await _download(other)

    assert "posts/yi-live.md" in files
    assert not any("curry" in name for name in files)
    assert json.loads(files["profile.json"])["handle"] == "yi"
    assert set(await _download(writer)) == {
        "profile.json",
        *(f"drafts/{r['id']}.md" for r in rows["post_working_copies"] if r["user_id"] == WRITER),
    }


async def _changed(client: httpx.AsyncClient) -> httpx.Response:
    """The export asked for after the content changed, so that it can only be a new one."""
    await _create(client, f"more-{uuid.uuid4().hex}", "新内容")
    return await client.get(_EXPORT)


async def _left(client: httpx.AsyncClient) -> int:
    """How many more exports the account gets."""
    for left in range(4):
        response = await _changed(client)
        if response.status_code == 429:
            return left
        assert response.status_code == 200, response.text
    raise AssertionError("no limit")


async def _retry_after(client: httpx.AsyncClient) -> int:
    seconds: int = (await client.get(_STATUS)).json()["retryAfterSeconds"]
    return seconds


async def test_同一份导出只算一次__下载程序多次索要(
    app: FastAPI, writer: httpx.AsyncClient
) -> None:
    await _upload(writer)
    for _ in range(2):
        with pytest.raises(BaseException):  # noqa: B017  # however the server reports the loss
            await _raw_export(app, [], lost_after=2)

    whole = [await writer.get(_EXPORT) for _ in range(3)]

    assert [response.status_code for response in whole] == [200] * 3
    assert len({response.content for response in whole}) == 1
    assert await _left(writer) == 2


async def test_同一份导出只算一次__次数用完仍能重下(writer: httpx.AsyncClient) -> None:
    for _ in range(2):
        assert (await _changed(writer)).status_code == 200
    third = await _changed(writer)

    assert await _retry_after(writer) == 0
    again = await writer.get(_EXPORT)

    assert again.status_code == 200, again.text
    assert again.content == third.content


async def test_同一份导出只算一次__不能无限重新打包(writer: httpx.AsyncClient) -> None:
    await _upload(writer)
    for _ in range(2):
        assert (await _changed(writer)).status_code == 200
    assert (await _changed(writer)).status_code == 200
    for _ in range(28):
        assert (await writer.get(_EXPORT)).status_code == 200
    assert (await writer.get(_STATUS)).json()["downloadSpent"] is False

    # both are let in while one request is left, and wait for the image
    last, late = sorted(
        await asyncio.gather(writer.get(_EXPORT), writer.get(_EXPORT)),
        key=lambda response: response.status_code,
    )
    refused = await writer.get(_EXPORT)

    assert last.status_code == 200, last.text
    for response in (late, refused):
        assert (response.status_code, response.json()["code"]) == (429, "export_spent")
        assert response.json()["detail"] == "这份导出已被请求 30 次，24 小时内的 3 次导出也已用完"
        assert response.json()["retryAfterSeconds"] > 0
    status = (await writer.get(_STATUS)).json()
    assert status["downloadSpent"] is True
    assert status["retryAfterSeconds"] > 0

    # changed content is another export: only the 3 in 24 hours stand in its way
    changed = await _changed(writer)
    assert (changed.status_code, changed.json()["code"]) == (429, "export_limit")
    assert (await writer.get(_STATUS)).json()["downloadSpent"] is False


async def test_同一份导出只算一次__内容变了或过了时限(
    app: FastAPI, writer: httpx.AsyncClient
) -> None:
    now = datetime(2026, 12, 1, 10, tzinfo=UTC)
    app.state.clock = lambda: now
    first = await writer.get(_EXPORT)
    second = await _changed(writer)
    assert second.content != first.content
    app.state.clock = lambda: now + timedelta(minutes=15)

    third = await writer.get(_EXPORT)

    assert third.status_code == 200, third.text
    assert third.headers["etag"] != second.headers["etag"]
    assert await _left(writer) == 0


async def test_同一份导出只算一次__同时要只计一次(writer: httpx.AsyncClient) -> None:
    await _upload(writer)

    responses = await asyncio.gather(*(writer.get(_EXPORT) for _ in range(5)))

    assert [response.status_code for response in responses] == [200] * 5
    assert len({response.content for response in responses}) == 1
    assert await _left(writer) == 2


async def test_同一份导出只算一次__账号之间不共用(
    app: FastAPI, writer: httpx.AsyncClient, db_session: AsyncSession
) -> None:
    # neither has a profile or anything written: the same content, byte for byte
    await add_writer(db_session, STRANGER)
    await add_writer(db_session, WRITER_B)
    # the file also says when each started
    await db_session.execute(update(AuthorAccount).values(created_at=AT))
    await db_session.commit()
    async with (
        same_app_client(app, sub=STRANGER) as one,
        same_app_client(app, sub=WRITER_B) as other,
    ):
        assert await _download(one) == await _download(other)
    # the site owner is counted apart from them, under no account id
    async with same_app_client(app, sub=AUTHOR) as owner:
        files = await _download(owner)

    assert json.loads(files["profile.json"]) == {"handle": None, "name": None, "bio": None}
    assert set(app.state.export_counts._counters) == {"", STRANGER, WRITER_B}


async def test_同一份导出只算一次__内容变了_站长退回(
    app: FastAPI, writer: httpx.AsyncClient, db_session: AsyncSession
) -> None:
    post_id = await _create(writer, "handed-in", "正文")
    submitted = await writer.post(f"{_ADMIN}/posts/{post_id}/submit", json={"version": 1})
    assert submitted.status_code == 200, submitted.text
    submission = (await db_session.scalars(select(PostReview.submission_id))).one()
    before = await writer.get(_EXPORT)
    async with same_app_client(app, sub=AUTHOR) as owner:
        returned = await owner.post(
            f"{_ADMIN}/reviews/{submission}/return", json={"reason": "请注明出处"}
        )
    assert returned.status_code == 204, returned.text

    after = await writer.get(_EXPORT)

    assert (before.status_code, after.status_code) == (200, 200)
    assert after.headers["etag"] != before.headers["etag"]
    # the two were counted as two of the three
    assert await _left(writer) == 1


async def test_导出自己的内容__同一个文件被请求五次(
    app: FastAPI, writer: httpx.AsyncClient, db_session: AsyncSession
) -> None:
    await add_reviews(db_session, WRITER)
    await db_session.execute(
        update(AuthorProfile)
        .where(AuthorProfile.user_id == WRITER)
        .values(proposed_name="林二", proposed_bio="新简介", proposed_at=AT)
    )
    await db_session.commit()
    await _upload(writer)
    for _ in range(2):
        sent: list[Message] = []
        with pytest.raises(BaseException):  # noqa: B017  # however the server reports the loss
            await _raw_export(app, sent, lost_after=2)
        assert sent[0]["status"] == 200

    whole = [await writer.get(_EXPORT) for _ in range(3)]

    assert [response.status_code for response in whole] == [200] * 3
    assert len({response.content for response in whole}) == 1
    for response in whole:
        assert int(response.headers["content-length"]) == len(response.content)
    with zipfile.ZipFile(io.BytesIO(whole[0].content)) as archive:
        assert archive.testzip() is None
    assert await _left(writer) == 2


async def test_同一份导出只算一次__退出后忘掉打开的那份(
    app: FastAPI, writer: httpx.AsyncClient
) -> None:
    await _download(writer)
    assert WRITER in app.state.export_counts._open

    left = await writer.post(f"{_STATUS}/leave", json={"keepPublished": False, "confirm": True})

    assert left.status_code == 204, left.text
    assert WRITER not in app.state.export_counts._open


async def test_导出可续传__分段取得(writer: httpx.AsyncClient) -> None:
    await _create(writer, "mine", "正文" * 100)
    await _upload(writer)

    asked = await writer.head(_EXPORT)

    assert asked.status_code == 200, asked.text
    assert asked.content == b""
    assert asked.headers["accept-ranges"] == "bytes"
    assert asked.headers["cache-control"] == "private, no-store"
    size, tag = int(asked.headers["content-length"]), asked.headers["etag"]
    third = size // 3
    parts = []
    for start, end in ((0, third - 1), (third, 2 * third - 1), (2 * third, size - 1)):
        part = await writer.get(_EXPORT, headers={"Range": f"bytes={start}-{end}", "If-Range": tag})
        assert part.status_code == 206, part.text
        assert part.headers["content-range"] == f"bytes {start}-{end}/{size}"
        assert part.headers["content-length"] == str(end - start + 1)
        assert part.headers["etag"] == tag
        parts.append(part.content)
    whole = await writer.get(_EXPORT)
    assert (whole.headers["content-length"], whole.headers["etag"]) == (str(size), tag)
    assert whole.headers["accept-ranges"] == "bytes"
    assert b"".join(parts) == whole.content
    with zipfile.ZipFile(io.BytesIO(whole.content)) as archive:
        assert archive.testzip() is None
    assert await _left(writer) == 2


async def test_导出可续传__内容已变的续传(writer: httpx.AsyncClient) -> None:
    first = await writer.get(_EXPORT, headers={"Range": "bytes=0-9"})
    assert first.status_code == 206, first.text
    await _create(writer, "mine", "正文")

    rest = await writer.get(
        _EXPORT, headers={"Range": "bytes=10-", "If-Range": first.headers["etag"]}
    )

    assert rest.status_code == 200, rest.text
    assert rest.headers["etag"] != first.headers["etag"]
    assert int(rest.headers["content-length"]) == len(rest.content)
    with zipfile.ZipFile(io.BytesIO(rest.content)) as archive:
        assert archive.testzip() is None


async def test_导出可续传__范围超出文件(writer: httpx.AsyncClient) -> None:
    size = len((await writer.get(_EXPORT)).content)

    refused = await writer.get(_EXPORT, headers={"Range": f"bytes={size}-"})

    assert refused.status_code == 416, refused.text
    assert refused.headers["content-range"] == f"bytes */{size}"
    assert refused.headers["content-type"] == "application/problem+json"
    assert refused.json()["code"] == "range_not_satisfiable"


@pytest.mark.parametrize("header", ["bytes=0-1,3-4", "bytes=5-4", "lines=0-1"])
async def test_导出可续传__不认的范围给整份(writer: httpx.AsyncClient, header: str) -> None:
    response = await writer.get(_EXPORT, headers={"Range": header})

    assert response.status_code == 200, response.text
    assert "content-range" not in response.headers
    assert int(response.headers["content-length"]) == len(response.content)


async def test_导出可续传__后缀超长(writer: httpx.AsyncClient) -> None:
    response = await writer.get(_EXPORT, headers={"Range": "bytes=-1000000"})

    assert response.status_code == 206, response.text
    size = len(response.content)
    assert response.headers["content-range"] == f"bytes 0-{size - 1}/{size}"
    with zipfile.ZipFile(io.BytesIO(response.content)) as archive:
        assert archive.testzip() is None


async def test_导出自己的内容__图片大小不符时中断(
    app: FastAPI, writer: httpx.AsyncClient, bucket: Any
) -> None:
    images = [await _upload(writer, 4), await _upload(writer, 5)]
    later = max(images, key=lambda image: uuid.UUID(image["id"]))
    bucket.put_object(Bucket=BUCKET, Key=_key(later), Body=b"x")
    sent: list[Message] = []

    with pytest.raises(Exception, match="export interrupted"):
        await _raw_export(app, sent)

    assert all(message["more_body"] for message in sent[1:])
    with pytest.raises(zipfile.BadZipFile):
        zipfile.ZipFile(io.BytesIO(b"".join(message["body"] for message in sent[1:])))
    assert app.state.export_memory.used == 0


async def test_导出可续传__范围停在图片中间时归还内存额度(
    app: FastAPI,
    writer: httpx.AsyncClient,
    db_session: AsyncSession,
    bucket: Any,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    size = 200 * 1024  # more than one piece is sent in
    row = image_row(WRITER)
    row.size_bytes = size
    db_session.add(row)
    await db_session.commit()
    bucket.put_object(Bucket=BUCKET, Key=f"media/{row.id.hex}.png", Body=b"\x01" * size)
    inside = (await writer.get(_EXPORT)).content.index(b"\x01" * size) + size // 2
    made = []
    real = export.zip_stream

    def kept(*args: Any) -> AsyncGenerator[bytes]:
        # held here, so that collecting the stream cannot give the budget back
        made.append(real(*args))
        return made[-1]

    monkeypatch.setattr(export, "zip_stream", kept)

    part = await writer.get(_EXPORT, headers={"Range": f"bytes=0-{inside}"})

    assert (part.status_code, len(part.content)) == (206, inside + 1), part.headers
    assert len(made) == 1
    assert app.state.export_memory.used == 0


@pytest.mark.parametrize("failure", ["存储不可用", "对象缺失"])
async def test_导出自己的内容__图片存储故障_只问大小(
    app: FastAPI,
    writer: httpx.AsyncClient,
    bucket: Any,
    monkeypatch: pytest.MonkeyPatch,
    failure: str,
) -> None:
    image = await _upload(writer)

    async def unavailable(*_: str) -> None:
        raise StorageUnavailable

    if failure == "对象缺失":
        bucket.delete_object(Bucket=BUCKET, Key=_key(image))
    else:
        monkeypatch.setattr(app.state.storage, "exists", unavailable)

    response = await writer.head(_EXPORT)

    assert response.status_code == 503, response.headers
    assert not app.state.export_counts._counters


async def test_导出可续传__只问大小不读图片(
    app: FastAPI, writer: httpx.AsyncClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    await _upload(writer)

    async def unread(*_: str) -> None:
        raise AssertionError("an image was read for a size")

    monkeypatch.setattr(app.state.storage, "get", unread)

    response = await writer.head(_EXPORT)

    assert response.status_code == 200, response.headers
    assert int(response.headers["content-length"]) > 0


async def test_同一份导出只算一次__只问大小不占带内容的次数(writer: httpx.AsyncClient) -> None:
    for _ in range(31):
        assert (await writer.head(_EXPORT)).status_code == 200

    assert (await writer.get(_EXPORT)).status_code == 200

    # all of it was the one export
    assert await _left(writer) == 2


@asynccontextmanager
async def _slow_receivers(
    app: FastAPI, count: int, *, at: bytes = b""
) -> AsyncIterator[asyncio.Event]:
    """`count` exports of the writer, each not taking the first piece that starts with `at`,
    until the event given is set."""
    release = asyncio.Event()
    holding = asyncio.Semaphore(0)

    async def stall(message: Message) -> None:
        if not release.is_set() and message.get("body", b"").startswith(at or b"PK"):
            holding.release()
            await release.wait()

    tasks = [asyncio.create_task(_raw_export(app, [], stall=stall)) for _ in range(count)]
    try:
        async with asyncio.timeout(20):
            for _ in range(count):
                await holding.acquire()
        yield release
    finally:
        release.set()
        await asyncio.gather(*tasks)


async def _published_image(app: FastAPI, client: httpx.AsyncClient) -> str:
    """An image readers can see: its public address."""
    image = await _upload(client)
    post_id = await _create(client, "with-image", f"![图]({image['url']})")
    await publish_as_owner_approved(app, client, post_id)
    return f"/api/v1{image['url']}"


async def test_导出不挤占别人__分很多段同时要(
    app: FastAPI, writer: httpx.AsyncClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    address = await _published_image(app, writer)
    places = app.state.export_places
    assert (places.per_key, places.wait_seconds) == (8, 15)
    reads: list[None] = []
    real = repositories.export_posts

    async def counted(*args: Any) -> Any:
        reads.append(None)
        return await real(*args)

    monkeypatch.setattr(repositories, "export_posts", counted)

    async with _slow_receivers(app, 8) as release:
        places.wait_seconds = 0.1
        for refused in (await writer.get(_EXPORT), await writer.head(_EXPORT)):
            assert refused.status_code == 429, refused.headers
            assert refused.headers["retry-after"] == "5"
        again = await writer.get(_EXPORT)
        assert again.json()["code"] == "export_busy"
        assert again.json()["detail"] == "同时下载的请求太多，请稍后再试"
        assert len(reads) == 8  # nothing was read for those refused
        assert (await writer.get(address)).status_code == 200
        # each account has places of its own
        async with same_app_client(app, sub=AUTHOR) as owner:
            await _download(owner)

        places.wait_seconds = 15
        ninth = asyncio.create_task(writer.get(_EXPORT))
        await asyncio.sleep(0.2)
        assert not ninth.done()
        release.set()
        assert (await ninth).status_code == 200


async def test_导出不挤占别人__请求结束即归还名额(app: FastAPI, writer: httpx.AsyncClient) -> None:
    app.state.export_places.wait_seconds = 0.1
    await _upload(writer)
    for _ in range(9):
        with pytest.raises(BaseException):  # noqa: B017  # however the server reports the loss
            await _raw_export(app, [], lost_after=2)
    for _ in range(9):
        refused = await writer.get(_EXPORT, headers={"Range": "bytes=1000000-"})
        assert refused.status_code == 416, refused.text
        assert (await writer.head(_EXPORT)).status_code == 200

    assert (await writer.get(_EXPORT)).status_code == 200


async def test_导出不挤占别人__慢速导出不占公开图片的内存(
    app: FastAPI, writer: httpx.AsyncClient
) -> None:
    address = await _published_image(app, writer)
    size = (await writer.get(address)).headers["content-length"]
    # room for one of the image, for readers
    app.state.reader_memory = ByteBudget(int(size), wait_seconds=0.1)
    assert app.state.export_memory.limit == 48 * 1024**2

    async with _slow_receivers(app, 1, at=b"\x89PNG"):
        assert app.state.export_memory.used == int(size)
        seen = await writer.get(address)

    assert seen.status_code == 200, seen.text


async def test_导出不挤占别人__八个慢速接收者不互相打断(
    app: FastAPI, writer: httpx.AsyncClient
) -> None:
    address = await _published_image(app, writer)
    size = int((await writer.get(address)).headers["content-length"])
    # the budget scaled down: as many of this image as it holds images of the largest size
    fit = app.state.export_memory.limit // (5 * 1024**2)
    app.state.export_memory = ByteBudget(fit * size, wait_seconds=0.1)

    async with _slow_receivers(app, 8, at=b"\x89PNG"):
        assert app.state.export_memory.used == 8 * size


async def test_导出不挤占别人__次数用完不读内容(
    app: FastAPI, writer: httpx.AsyncClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    await _upload(writer)
    for _ in range(3):
        assert (await _changed(writer)).status_code == 200
    later = app.state.clock() + timedelta(minutes=15)
    app.state.clock = lambda: later

    async def unread(*_: object) -> None:
        raise AssertionError("content was read for an account with no export left")

    with monkeypatch.context() as patched:
        patched.setattr(repositories, "export_posts", unread)
        patched.setattr(app.state.storage, "get", unread)
        patched.setattr(app.state.storage, "exists", unread)
        for refused in (await writer.get(_EXPORT), await writer.head(_EXPORT)):
            assert refused.status_code == 429, refused.headers
        assert (await writer.get(_EXPORT)).json()["code"] == "export_limit"
        patched.undo()
        patched.setattr(repositories, "export_posts", unread)
        status = (await writer.get(_STATUS)).json()
        assert status["retryAfterSeconds"] > 0
        assert status["downloadSpent"] is False


async def test_导出自己的内容__查询状态时图片只查一次(
    writer: httpx.AsyncClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    for _ in range(3):
        assert (await _changed(writer)).status_code == 200
    reads: list[None] = []
    real = repositories.export_media

    async def counted(*args: Any) -> Any:
        reads.append(None)
        return await real(*args)

    monkeypatch.setattr(repositories, "export_media", counted)

    assert (await writer.get(_STATUS)).json()["retryAfterSeconds"] == 0

    assert len(reads) == 1


async def test_导出可续传__超过上限给整份(
    writer: httpx.AsyncClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    await _upload(writer)
    size = len((await writer.get(_EXPORT)).content)
    monkeypatch.setattr(export, "MAX_RANGED_BYTES", size - 1)

    asked = await writer.head(_EXPORT)
    assert asked.headers["content-length"] == str(size)
    assert "accept-ranges" not in asked.headers
    for header in ("bytes=0-9", f"bytes={size}-"):
        whole = await writer.get(_EXPORT, headers={"Range": header})
        assert whole.status_code == 200, whole.text
        assert (whole.headers["content-length"], len(whole.content)) == (str(size), size)
        assert "accept-ranges" not in whole.headers
        assert "content-range" not in whole.headers


_BROWSER = {"Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8"}
_PAGE = "/write/data"


def _back_to_page(response: httpx.Response, query: str) -> None:
    assert response.status_code == 303, response.text
    assert response.headers["location"] == f"{_PAGE}?{query}"
    assert response.headers["cache-control"] == "private, no-store"
    assert response.content == b""


async def test_直接打开下载地址被拒时回到页面__名额满时直接打开(
    app: FastAPI, writer: httpx.AsyncClient
) -> None:
    places = app.state.export_places
    places.wait_seconds = 0.1
    for _ in range(places.per_key):
        assert await places.enter(WRITER)

    for method in ("GET", "HEAD"):
        _back_to_page(
            await writer.request(method, _EXPORT, headers=_BROWSER),
            "refused=export_busy",
        )
    assert (await writer.get(_EXPORT)).json()["code"] == "export_busy"


async def test_直接打开下载地址被拒时回到页面__下载程序照旧(
    app: FastAPI, writer: httpx.AsyncClient
) -> None:
    now = datetime(2026, 12, 1, 10, tzinfo=UTC)
    for minutes in (0, 15, 30):
        app.state.clock = lambda minutes=minutes: now + timedelta(minutes=minutes)
        await _download(writer)
    app.state.clock = lambda: now + timedelta(hours=1)
    wait = 23 * 3600

    for accept in ({}, {"Accept": "*/*"}, {"Accept": "application/zip"}):
        refused = await writer.get(_EXPORT, headers=accept)
        assert refused.status_code == 429, refused.text
        assert refused.headers["content-type"] == "application/problem+json"
        assert refused.headers["retry-after"] == str(wait)
        assert refused.json()["code"] == "export_limit"
        assert "location" not in refused.headers
    _back_to_page(await writer.get(_EXPORT, headers=_BROWSER), "refused=export_limit")
    # only the download address: the page's own question is answered as before
    assert (await writer.get(_STATUS, headers=_BROWSER)).status_code == 200


async def test_直接打开下载地址被拒时回到页面__登录过期与不是作者(
    app: FastAPI, writer: httpx.AsyncClient
) -> None:
    async with same_app_client(app, sub=None) as nobody:
        _back_to_page(await nobody.get(_EXPORT, headers=_BROWSER), "refused=refused")
        assert (await nobody.get(_EXPORT)).status_code == 401
        stranger = {"Cookie": f"cx_access={token(sub=STRANGER)}", **_BROWSER}
        _back_to_page(await nobody.get(_EXPORT, headers=stranger), "refused=refused")


async def test_直接打开下载地址被拒时回到页面__图片存储故障(
    writer: httpx.AsyncClient, bucket: Any
) -> None:
    image = await _upload(writer)
    bucket.delete_object(Bucket=BUCKET, Key=f"media/{uuid.UUID(image['id']).hex}.png")

    refused = await writer.get(_EXPORT)
    assert refused.status_code == 503, refused.text
    _back_to_page(await writer.get(_EXPORT, headers=_BROWSER), "refused=refused")


@pytest.mark.parametrize(
    ("who", "code"),
    [
        ("没登录", "unauthenticated"),
        ("没开始写作", "not_started"),
        ("被停写后退出", "writing_stopped"),
        ("站长没过两步验证", "mfa_required"),
        ("开关关着_没开始过_没开两步验证", "mfa_required"),
        ("开关关着_没开始过_开了两步验证", "not_author"),
        ("作者遇到图片存储不可用", "storage_unavailable"),
    ],
)
async def test_网址里看不出某个人的状态__各种拒绝的网址都一样(
    app: FastAPI,
    writer: httpx.AsyncClient,
    db_session: AsyncSession,
    bucket: Any,
    who: str,
    code: str,
) -> None:
    sub: str | None = STRANGER
    mfa = False
    if who == "没登录":
        sub = None
    elif who == "被停写后退出":
        db_session.add(WritingStop(user_id=STRANGER, stopped_at=AT))
        await db_session.commit()
    elif who == "站长没过两步验证":
        sub = AUTHOR
    elif who.startswith("开关关着"):
        app.state.settings.open_writing_enabled = False
        mfa = code == "not_author"
    elif who == "作者遇到图片存储不可用":
        sub = WRITER
        image = await _upload(writer)
        bucket.delete_object(Bucket=BUCKET, Key=f"media/{uuid.UUID(image['id']).hex}.png")
    cookie = {} if sub is None else {"Cookie": f"cx_access={token(sub=sub, mfa=mfa)}"}

    async with same_app_client(app, sub=None) as client:
        plain = await client.get(_EXPORT, headers=cookie)
        opened = await client.get(_EXPORT, headers={**cookie, **_BROWSER})

    assert plain.json()["code"] == code, plain.text  # it is this refusal that is looked at
    _back_to_page(opened, "refused=refused")


@pytest.mark.parametrize(
    ("code", "written"),
    [
        ("export_busy", "export_busy"),
        ("export_limit", "export_limit"),
        ("export_spent", "export_spent"),
        ("writing_stopped", "refused"),
        ("a_code_made_up_later", "refused"),
        (None, "refused"),
    ],
)
async def test_直接打开下载地址被拒时回到页面__网址只写页面认得的代码(
    writer: httpx.AsyncClient,
    monkeypatch: pytest.MonkeyPatch,
    code: str | None,
    written: str,
) -> None:
    async def refuse(*_: object, **__: object) -> None:
        extra: dict[str, object] | None = {"code": code} if code else None
        raise TooManyRequestsError("拒绝", 61, extra=extra)

    monkeypatch.setattr(service, "export_content", refuse)

    # the address is kept in access logs: no other code, and no wait
    _back_to_page(await writer.get(_EXPORT, headers=_BROWSER), f"refused={written}")


async def test_直接打开下载地址被拒时回到页面__续传不转回页面(
    app: FastAPI, writer: httpx.AsyncClient
) -> None:
    places = app.state.export_places
    places.wait_seconds = 0.1
    for _ in range(places.per_key):
        assert await places.enter(WRITER)

    # a resumed download would save the page into the ZIP
    refused = await writer.get(_EXPORT, headers={"Range": "bytes=100-", **_BROWSER})

    assert refused.status_code == 429, refused.text
    assert refused.json()["code"] == "export_busy"
    assert refused.headers["retry-after"] == "5"
    assert "location" not in refused.headers

"""Uploading images: who may, what is kept, safe retries and the two limits (design D8, D12).

Real PostgreSQL; the bucket is moto's, behind an endpoint that does not resolve (design D26).
"""

from __future__ import annotations

import asyncio
import re
import uuid
from collections.abc import AsyncIterator, Awaitable, Iterator
from datetime import UTC, datetime, timedelta
from typing import Any

import boto3
import httpx
import pytest
from fastapi import FastAPI
from moto import mock_aws
from sqlalchemy import func, select, text
from sqlalchemy.ext.asyncio import AsyncSession

from app.content.inbox.package import media_id as package_media_id
from app.content.inbox.package import post_id
from app.content.inbox.service import DraftStore
from app.content.media import service as media_service
from app.content.media.models import Media
from app.core.images import CleanImage
from app.core.quota import day_start, lock_quota
from app.core.writers import KEPT_OWNER, REMOVED_OWNER
from tests.image_samples import jpeg, png, png_chunk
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
from tests.integration.test_agent_drafts import _package

ENDPOINT = "http://s3.invalid"
REGION = "ap-southeast-1"
BUCKET = "curryxu-media-test"
_MEDIA = "/api/v1/admin/media"
_MB = 1024 * 1024
_FILE_LIMIT = 5 * _MB
_TOTAL_LIMIT = 2 * 1024**3
_WRITER_LIMIT = 200 * _MB
_GUEST_LIMIT = 3 * 1024**3
_SITE_FULL = "全站图片空间已满，请联系站长"
_DAY_FULL = "今天已传满 50 张，明天 00:00 后恢复"
_FULL = "图片已用 1.99 GB（上限 2 GB）。删掉不用的图片，30 天后腾出空间"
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


def _put(
    client: httpx.AsyncClient, content: Any, media_id: uuid.UUID | None = None
) -> Awaitable[httpx.Response]:
    return client.put(
        f"{_MEDIA}/{media_id or uuid.uuid4()}",
        content=content,
        headers={"Content-Type": "application/octet-stream"},
    )


async def _chunks(data: bytes) -> AsyncIterator[bytes]:
    """A body whose length is not announced."""
    for start in range(0, len(data), 64 * 1024):
        yield data[start : start + 64 * 1024]


def _png_of_size(size: int) -> bytes:
    """A small picture padded with pixel data, which is kept as it is, to exactly `size` bytes."""
    plain = png(20, 10)
    end = png_chunk(b"IEND", b"")
    padding = size - len(plain) - 12
    return plain.removesuffix(end) + png_chunk(b"IDAT", bytes(padding)) + end


def _row(
    *,
    size_bytes: int = 1,
    created_at: datetime = _NOW,
    deleted_at: datetime | None = None,
    media_id: uuid.UUID | None = None,
    user_id: str | None = None,
) -> Media:
    return Media(
        id=media_id or uuid.uuid4(),
        ext="png",
        width=1,
        height=1,
        size_bytes=size_bytes,
        created_at=created_at,
        updated_at=created_at,
        deleted_at=deleted_at,
        user_id=user_id,
    )


async def _add(session: AsyncSession, *rows: Media) -> None:
    session.add_all(rows)
    await session.commit()


async def _count(session: AsyncSession) -> int:
    count = (await session.execute(select(func.count()).select_from(Media))).scalar_one()
    await session.rollback()
    return count


def _keys(bucket: Any) -> list[str]:
    return [item["Key"] for item in bucket.list_objects_v2(Bucket=BUCKET).get("Contents", [])]


def _assert_problem(response: httpx.Response, status: int, code: str | None) -> None:
    assert response.status_code == status, response.text
    assert response.headers["content-type"].startswith("application/problem+json")
    assert response.json().get("code") == code
    assert response.headers["cache-control"] == "private, no-store"


@pytest.mark.parametrize(
    ("options", "status", "code"),
    [
        ({"cookie": None}, 401, "unauthenticated"),
        ({"sub": STRANGER}, 403, "not_author"),
        ({"origin": "https://curryxu.com"}, 403, "origin_not_allowed"),
    ],
    ids=["未登录", "非作者", "其他来源"],
)
async def test_只有作者能上传和管理图片__无权上传被拒且条数不变(
    app: FastAPI,
    postgres_url: str,
    db_session: AsyncSession,
    bucket: Any,
    options: dict[str, Any],
    status: int,
    code: str,
) -> None:
    async with admin_client(postgres_url, app=app, **options) as client:
        response = await _put(client, png(20, 10))

        assert _keys(bucket) == []

    _assert_problem(response, status, code)
    assert await _count(db_session) == 0


async def test_可接受的图片__合格图片返回地址宽高和用量(
    author: httpx.AsyncClient, bucket: Any
) -> None:
    media_id = uuid.uuid4()
    data = jpeg(1600, 1200)

    response = await _put(author, data, media_id)

    assert response.status_code == 201, response.text
    assert response.headers["cache-control"] == "private, no-store"
    body = response.json()
    assert re.fullmatch(r"/media/[0-9a-f]{32}-1600x1200\.jpg", body["url"])
    stored = bucket.get_object(Bucket=BUCKET, Key=f"media/{media_id.hex}.jpg")
    assert stored["ContentType"] == "image/jpeg"
    size = len(stored["Body"].read())
    assert body == {
        "id": str(media_id),
        "url": f"/media/{media_id.hex}-1600x1200.jpg",
        "width": 1600,
        "height": 1200,
        "sizeBytes": size,
        "usage": {
            "totalBytes": size,
            "totalLimitBytes": _TOTAL_LIMIT,
            "todayCount": 1,
            "dailyLimit": 50,
        },
    }


async def test_图片地址稳定__地址形式(author: httpx.AsyncClient) -> None:
    response = await _put(author, png(800, 600))

    assert re.fullmatch(r"/media/[0-9a-f]{32}-800x600\.png", response.json()["url"])


async def test_去掉附带信息__存下的照片不含EXIF(author: httpx.AsyncClient, bucket: Any) -> None:
    media_id = uuid.uuid4()

    await _put(author, jpeg(40, 30, exif_gps=True), media_id)

    stored = bucket.get_object(Bucket=BUCKET, Key=f"media/{media_id.hex}.jpg")["Body"].read()
    assert b"Exif" not in stored


async def test_可接受的图片__不合格内容不保存(
    author: httpx.AsyncClient, db_session: AsyncSession, bucket: Any
) -> None:
    response = await _put(author, b"<svg xmlns='http://www.w3.org/2000/svg'/>")

    _assert_problem(response, 400, "validation_failed")
    assert response.json()["errors"] == [
        {"field": "file", "code": "unsupported_type", "message": "只支持 JPEG、PNG、WebP、GIF"}
    ]
    assert await _count(db_session) == 0
    assert _keys(bucket) == []


async def test_上传可安全重试__响应丢失后重试得到已保存的那张(
    author: httpx.AsyncClient, db_session: AsyncSession, bucket: Any
) -> None:
    media_id = uuid.uuid4()
    first = await _put(author, png(20, 10), media_id)

    again = await _put(author, png(30, 10), media_id)

    assert (first.status_code, again.status_code) == (201, 200)
    assert again.json() == first.json()
    assert await _count(db_session) == 1
    stored = bucket.get_object(Bucket=BUCKET, Key=f"media/{media_id.hex}.png")["Body"].read()
    assert stored == png(20, 10)


async def test_上传可安全重试__当天传满后重试仍返回已保存的那张(
    author: httpx.AsyncClient, db_session: AsyncSession
) -> None:
    media_id = uuid.uuid4()
    await _add(db_session, _row(media_id=media_id), *(_row() for _ in range(49)))

    response = await _put(author, png(20, 10), media_id)

    assert response.status_code == 200, response.text


async def test_上传可安全重试__已删除图片的编号不能再用(
    author: httpx.AsyncClient, db_session: AsyncSession, bucket: Any
) -> None:
    media_id = uuid.uuid4()
    await _add(db_session, _row(media_id=media_id, deleted_at=_NOW))

    response = await _put(author, png(20, 10), media_id)

    _assert_problem(response, 409, "id_in_use")
    assert response.json()["message"] == "该编号已被使用"
    assert _keys(bucket) == []


async def test_上传可安全重试__存储不可用时不留记录恢复后成功(
    author: httpx.AsyncClient, db_session: AsyncSession, bucket: Any
) -> None:
    media_id = uuid.uuid4()
    bucket.delete_bucket(Bucket=BUCKET)

    failed = await _put(author, png(20, 10), media_id)

    _assert_problem(failed, 503, "storage_unavailable")
    assert failed.json()["message"] == "图片存储暂时不可用"
    assert await _count(db_session) == 0

    bucket.create_bucket(Bucket=BUCKET, CreateBucketConfiguration={"LocationConstraint": REGION})
    retried = await _put(author, png(20, 10), media_id)

    assert retried.status_code == 201, retried.text


@pytest.mark.parametrize("announced", [True, False], ids=["带长度", "不带长度"])
@pytest.mark.parametrize("size", [3 * _MB // 2, _FILE_LIMIT], ids=["1.5MB", "正好5MB"])
async def test_可接受的图片__超过1MB到5MB的图片能传(
    author: httpx.AsyncClient, size: int, announced: bool
) -> None:
    data = _png_of_size(size)

    response = await _put(author, data if announced else _chunks(data))

    assert response.status_code == 201, response.text
    assert response.json()["sizeBytes"] == size


@pytest.mark.parametrize("announced", [True, False], ids=["带长度", "不带长度"])
async def test_可接受的图片__超过5MB返回413(
    author: httpx.AsyncClient, db_session: AsyncSession, bucket: Any, announced: bool
) -> None:
    data = _png_of_size(_FILE_LIMIT + 1)

    response = await _put(author, data if announced else _chunks(data))

    _assert_problem(response, 413, None)
    assert response.json()["message"] == "提交的内容过大"
    assert await _count(db_session) == 0
    assert _keys(bucket) == []


async def test_可接受的图片__处理后超过5MB返回413(
    author: httpx.AsyncClient,
    db_session: AsyncSession,
    bucket: Any,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    # today's cleaner only takes parts away, so a larger result has to be stood in for
    grown = CleanImage("png", 1, 1, bytes(_FILE_LIMIT + 1))
    monkeypatch.setattr(media_service, "clean_image", lambda _: grown)

    response = await _put(author, png(20, 10))

    _assert_problem(response, 413, None)
    assert await _count(db_session) == 0
    assert _keys(bucket) == []


async def test_可接受的图片__其他写作接口仍限1MB(author: httpx.AsyncClient) -> None:
    posts = await author.put(f"/api/v1/admin/posts/{uuid.uuid4()}", content=b" " * (_MB + 1))
    other_method = await author.post(f"{_MEDIA}/{uuid.uuid4()}", content=b" " * (_MB + 1))

    assert (posts.status_code, other_method.status_code) == (413, 413)


async def test_上传上限__当天用完时并发两个只成一个(
    author: httpx.AsyncClient, db_session: AsyncSession
) -> None:
    await _add(db_session, *(_row() for _ in range(49)))

    responses = await _queued(db_session, _put(author, png(20, 10)), _put(author, png(20, 10)))

    assert sorted(r.status_code for r in responses) == [201, 429]
    refused = next(r for r in responses if r.status_code == 429)
    assert refused.json()["message"] == _DAY_FULL
    # server reasons in the interface language: the page words it from these
    assert refused.json()["code"] == "daily_limit"
    assert refused.json()["params"] == {"limit": 50}
    # one hour to midnight in Shanghai
    assert refused.headers["retry-after"] == "3600"
    assert await _count(db_session) == 50


async def test_上传可安全重试__同一编号并发只存一张(
    author: httpx.AsyncClient, db_session: AsyncSession
) -> None:
    media_id = uuid.uuid4()

    responses = await _queued(
        db_session, _put(author, png(20, 10), media_id), _put(author, png(20, 10), media_id)
    )

    assert sorted(r.status_code for r in responses) == [200, 201]
    assert await _count(db_session) == 1


async def _queued(
    session: AsyncSession,
    *requests: Awaitable[httpx.Response],
    locks: tuple[str, ...] = ("media:owner",),
) -> list[httpx.Response]:
    """Holds the quota locks until every request waits for one, so that they really overlap."""
    for name in locks:
        await lock_quota(session, name)
    waiting = text("SELECT count(*) FROM pg_locks WHERE locktype = 'advisory' AND NOT granted")
    tasks = [asyncio.ensure_future(request) for request in requests]
    for _ in range(1000):  # about ten seconds
        if (await session.execute(waiting)).scalar_one() == len(tasks):
            break
        await asyncio.sleep(0.01)
    else:
        for task in tasks:
            task.cancel()
        await session.rollback()
        await asyncio.gather(*tasks, return_exceptions=True)
        pytest.fail("the requests never waited together")
    await session.commit()
    return list(await asyncio.gather(*tasks))


@pytest.mark.parametrize(
    ("created_at", "now", "status"),
    [
        # 23:59:59 and the next 00:00 in Shanghai
        ("2030-01-01T15:00:00Z", "2030-01-01T15:59:59Z", 429),
        ("2030-01-01T15:00:00Z", "2030-01-01T16:00:00Z", 201),
        # 01:00 and 09:00 of one Shanghai day, which are two UTC days
        ("2030-01-01T17:00:00Z", "2030-01-02T01:00:00Z", 429),
    ],
    ids=["当天最后一秒", "次日0点", "按上海日期不按UTC"],
)
async def test_上传上限__按上海自然日计数(
    app: FastAPI,
    author: httpx.AsyncClient,
    db_session: AsyncSession,
    created_at: str,
    now: str,
    status: int,
) -> None:
    stamp = datetime.fromisoformat(created_at)
    # deleted ones were uploaded all the same
    await _add(
        db_session,
        _row(created_at=stamp, deleted_at=stamp),
        *(_row(created_at=stamp) for _ in range(49)),
    )
    app.state.clock = lambda: datetime.fromisoformat(now)

    response = await _put(author, png(20, 10))

    assert response.status_code == status, response.text
    if status == 201:
        assert response.json()["usage"]["todayCount"] == 1


@pytest.mark.parametrize(
    "deleted_at", [None, _NOW - timedelta(days=29)], ids=["在用", "删除29天仍可恢复"]
)
async def test_上传上限__总量满了返回409并说明已用量(
    author: httpx.AsyncClient,
    db_session: AsyncSession,
    bucket: Any,
    deleted_at: datetime | None,
) -> None:
    data = png(20, 10)
    used = _TOTAL_LIMIT - len(data) + 1
    old = _NOW - timedelta(days=60)
    await _add(
        db_session,
        _row(size_bytes=used // 2, created_at=old),
        _row(size_bytes=used - used // 2, created_at=old, deleted_at=deleted_at),
    )

    response = await _put(author, data)

    _assert_problem(response, 409, "storage_full")
    assert response.json()["message"] == _FULL
    assert response.json()["params"] == {"usedBytes": used, "limitBytes": _TOTAL_LIMIT}
    assert await _count(db_session) == 2
    assert _keys(bucket) == []


async def test_上传上限__刚好装得下且不计删除超过30天的(
    author: httpx.AsyncClient, db_session: AsyncSession
) -> None:
    data = png(20, 10)
    used = _TOTAL_LIMIT - len(data)
    old = _NOW - timedelta(days=60)
    await _add(
        db_session,
        _row(size_bytes=used // 2, created_at=old),
        _row(size_bytes=used - used // 2, created_at=old),
        _row(size_bytes=_MB, created_at=old, deleted_at=_NOW - timedelta(days=31)),
    )

    response = await _put(author, data)

    assert response.status_code == 201, response.text
    assert response.json()["usage"]["totalBytes"] == _TOTAL_LIMIT


def _filling(total: int, *, user_id: str | None) -> list[Media]:
    """Old rows of `total` bytes in all, each small enough for the column."""
    old = _NOW - timedelta(days=60)
    full, rest = divmod(total, 1024**3)
    sizes = [1024**3] * full + [rest]
    return [_row(size_bytes=size, created_at=old, user_id=user_id) for size in sizes]


async def test_上传上限__受邀作者的上限(
    app: FastAPI, postgres_url: str, author: httpx.AsyncClient, db_session: AsyncSession
) -> None:
    await add_writer(db_session, WRITER)
    open_writing_in(app)
    await _add(db_session, *(_row(user_id=WRITER) for _ in range(20)))

    async with admin_client(postgres_url, app=app, sub=WRITER) as writer:
        refused = await _put(writer, png(20, 10))
    accepted = await _put(author, png(20, 10))

    _assert_problem(refused, 429, "daily_limit")
    assert refused.json()["message"] == "今天已传满 20 张，明天 00:00 后恢复"
    assert refused.json()["params"] == {"limit": 20}
    assert accepted.status_code == 201, accepted.text
    assert accepted.json()["usage"]["todayCount"] == 1
    assert accepted.json()["usage"]["dailyLimit"] == 50


@pytest.mark.parametrize("over", [1, 0], ids=["差一个字节装不下", "刚好装得下"])
async def test_上传上限__受邀作者总量(
    app: FastAPI, postgres_url: str, db_session: AsyncSession, bucket: Any, over: int
) -> None:
    await add_writer(db_session, WRITER)
    open_writing_in(app)
    data = png(20, 10)
    used = _WRITER_LIMIT - len(data) + over
    await _add(db_session, *_filling(used, user_id=WRITER))

    async with admin_client(postgres_url, app=app, sub=WRITER) as writer:
        response = await _put(writer, data)

    if not over:
        assert response.status_code == 201, response.text
        assert response.json()["usage"]["totalBytes"] == _WRITER_LIMIT
        assert response.json()["usage"]["totalLimitBytes"] == _WRITER_LIMIT
        assert response.json()["usage"]["dailyLimit"] == 20
        return
    _assert_problem(response, 409, "storage_full")
    assert response.json()["message"] == (
        "图片已用 199 MB（上限 200 MB）。删掉不用的图片，30 天后腾出空间"
    )
    assert response.json()["params"] == {"usedBytes": used, "limitBytes": _WRITER_LIMIT}
    assert _keys(bucket) == []


async def test_上传上限__全站满了(
    app: FastAPI,
    postgres_url: str,
    author: httpx.AsyncClient,
    db_session: AsyncSession,
    bucket: Any,
) -> None:
    """The others' pool is full: 甲 is refused, the site owner is not."""
    await add_writer(db_session, WRITER)
    open_writing_in(app)
    data = png(20, 10)
    others = _GUEST_LIMIT - _MB - len(data) + 1
    await _add(
        db_session,
        _row(size_bytes=_MB, user_id=WRITER),
        *_filling(1024**3, user_id=None),
        *_filling(others, user_id=WRITER_B),
    )

    async with admin_client(postgres_url, app=app, sub=WRITER) as writer:
        refused = await _put(writer, data)
    assert _keys(bucket) == []
    accepted = await _put(author, data)

    _assert_problem(refused, 409, "site_full")
    # the fixed sentence and nothing else: no amount of anybody's
    assert refused.json() == {
        "type": "about:blank",
        "title": "Conflict",
        "status": 409,
        "detail": _SITE_FULL,
        "statusCode": 409,
        "message": _SITE_FULL,
        "error": "Conflict",
        "code": "site_full",
    }
    assert accepted.status_code == 201, accepted.text


async def test_上传上限__站长自己满了不影响别人(
    app: FastAPI, postgres_url: str, author: httpx.AsyncClient, db_session: AsyncSession
) -> None:
    await add_writer(db_session, WRITER)
    open_writing_in(app)
    data = png(20, 10)
    await _add(db_session, *_filling(_TOTAL_LIMIT - len(data) + 1, user_id=None))

    refused = await _put(author, data)
    async with admin_client(postgres_url, app=app, sub=WRITER) as writer:
        accepted = await _put(writer, data)

    _assert_problem(refused, 409, "storage_full")
    assert accepted.status_code == 201, accepted.text


# what leaving writes in place of the account id, on what stays public and on what is deleted
@pytest.mark.parametrize(
    ("deleted_at", "left_by"),
    [
        (None, KEPT_OWNER),
        (_NOW - timedelta(days=29), REMOVED_OWNER),
        # leaving writes the day only: this one may have left at 23:59, not 30 days ago yet
        (day_start(_NOW - timedelta(days=30)), REMOVED_OWNER),
    ],
    ids=["保留的在用", "删除29天仍可恢复", "离开只记到天未满30天"],
)
async def test_上传上限__全站仍计退出后留下的图和删除不到30天的(
    app: FastAPI,
    postgres_url: str,
    db_session: AsyncSession,
    bucket: Any,
    deleted_at: datetime | None,
    left_by: str,
) -> None:
    await add_writer(db_session, WRITER)
    open_writing_in(app)
    data = png(20, 10)
    await _add(
        db_session,
        *_filling(_GUEST_LIMIT - _MB - len(data) + 1, user_id=left_by),
        _row(size_bytes=_MB, deleted_at=deleted_at, user_id=left_by),
    )

    async with admin_client(postgres_url, app=app, sub=WRITER) as writer:
        response = await _put(writer, data)

    _assert_problem(response, 409, "site_full")
    assert _keys(bucket) == []


async def test_上传上限__全站刚好装得下且不计删除超过30天的(
    app: FastAPI, postgres_url: str, db_session: AsyncSession
) -> None:
    await add_writer(db_session, WRITER)
    open_writing_in(app)
    data = png(20, 10)
    await _add(
        db_session,
        *_filling(_GUEST_LIMIT - len(data), user_id=WRITER_B),
        _row(size_bytes=_MB, deleted_at=_NOW - timedelta(days=31), user_id=WRITER_B),
    )

    async with admin_client(postgres_url, app=app, sub=WRITER) as writer:
        response = await _put(writer, data)

    assert response.status_code == 201, response.text


async def test_离开时写下的时间对不回账号__全站只对离开留下的图多算一天(
    app: FastAPI, postgres_url: str, db_session: AsyncSession
) -> None:
    await add_writer(db_session, WRITER)
    open_writing_in(app)
    data = png(20, 10)
    await _add(
        db_session,
        *_filling(_GUEST_LIMIT - len(data), user_id=WRITER_B),
        # a writer's own deletion, to the moment: past 30 days, not counted
        _row(size_bytes=_MB, deleted_at=day_start(_NOW - timedelta(days=30)), user_id=WRITER_B),
        # left 31 days ago
        _row(
            size_bytes=_MB,
            deleted_at=day_start(_NOW - timedelta(days=31)),
            user_id=REMOVED_OWNER,
        ),
    )

    async with admin_client(postgres_url, app=app, sub=WRITER) as writer:
        response = await _put(writer, data)

    assert response.status_code == 201, response.text


async def test_离开时写下的时间对不回账号__平时删除不变(
    app: FastAPI, author: httpx.AsyncClient, db_session: AsyncSession
) -> None:
    media_id = uuid.uuid4()
    assert (await _put(author, png(20, 10), media_id)).status_code == 201

    assert (await author.post(f"{_MEDIA}/{media_id}/delete")).status_code == 204
    assert await db_session.scalar(select(Media.deleted_at)) == _NOW
    await db_session.rollback()
    app.state.clock = lambda: _NOW + timedelta(days=29)
    restored = await author.post(f"{_MEDIA}/{media_id}/restore")

    assert restored.status_code == 200, restored.text


async def test_上传上限__全站差一张时两个账号并发只成一个(
    app: FastAPI, postgres_url: str, db_session: AsyncSession
) -> None:
    await add_writer(db_session, WRITER)
    open_writing_in(app)
    await add_writer(db_session, WRITER_B)
    data = png(20, 10)
    await _add(db_session, *_filling(_GUEST_LIMIT - len(data), user_id=REMOVED_OWNER))

    async with (
        admin_client(postgres_url, app=app, sub=WRITER) as writer,
        admin_client(postgres_url, app=app, sub=WRITER_B) as another,
    ):
        responses = await _queued(
            db_session, _put(writer, data), _put(another, data), locks=("media:guests",)
        )

    assert sorted(r.status_code for r in responses) == [201, 409]
    refused = next(r for r in responses if r.status_code == 409)
    assert refused.json()["code"] == "site_full"


async def test_图片按账号隔离__站长与别人同时用同一编号(
    app: FastAPI,
    postgres_url: str,
    author: httpx.AsyncClient,
    db_session: AsyncSession,
    bucket: Any,
) -> None:
    """The two pools have a lock each, and the id is still taken once."""
    await add_writer(db_session, WRITER)
    open_writing_in(app)
    media_id = uuid.uuid4()

    async with admin_client(postgres_url, app=app, sub=WRITER) as writer:
        responses = await _queued(
            db_session,
            _put(author, png(20, 10), media_id),
            _put(writer, png(30, 40), media_id),
            locks=("media:owner", "media:guests"),
        )

    assert sorted(r.status_code for r in responses) == [201, 409], [r.text for r in responses]
    refused = next(r for r in responses if r.status_code == 409)
    assert refused.json()["code"] == "id_in_use"
    assert await _count(db_session) == 1
    # the bytes stored are those of the one that was accepted
    accepted = next(r for r in responses if r.status_code == 201)
    stored = bucket.get_object(Bucket=BUCKET, Key=f"media/{media_id.hex}.png")["Body"].read()
    assert len(stored) == accepted.json()["sizeBytes"]


async def test_上传上限__别人的锁被占着时站长照常上传(
    author: httpx.AsyncClient, db_session: AsyncSession
) -> None:
    await lock_quota(db_session, "media:guests")

    response = await asyncio.wait_for(_put(author, png(20, 10)), 5)

    assert response.status_code == 201, response.text
    await db_session.rollback()


async def test_图片按账号隔离__编号的锁与额度的锁分开(
    app: FastAPI,
    author: httpx.AsyncClient,
    db_session: AsyncSession,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """The id is the client's choice: its lock must not be able to stand in for a quota's."""
    held: list[tuple[int, int]] = []
    put = app.state.storage.put

    async def observed(*args: Any) -> None:
        # objsubid 1 is a lock of one 64-bit key, 2 a lock of two 32-bit keys
        found = await db_session.execute(
            text(
                "SELECT objsubid, count(*) FROM pg_locks WHERE locktype = 'advisory' AND granted"
                " AND database = (SELECT oid FROM pg_database WHERE datname = current_database())"
                " GROUP BY objsubid ORDER BY objsubid"
            )
        )
        held.extend((row[0], row[1]) for row in found)
        await db_session.rollback()
        await put(*args)

    monkeypatch.setattr(app.state.storage, "put", observed)

    response = await _put(author, png(20, 10))

    assert response.status_code == 201, response.text
    # the pool's among the quota names, the id's among keys of its own
    assert held == [(1, 1), (2, 1)]


def test_只有作者能上传和管理图片__接口契约声明二进制请求体(app: FastAPI) -> None:
    operation = app.openapi()["paths"][f"{_MEDIA}/{{media_id}}"]["put"]

    assert operation["requestBody"] == {
        "required": True,
        "content": {"application/octet-stream": {"schema": {"type": "string", "format": "binary"}}},
    }
    assert {"200", "201", "400", "401", "403", "408", "409", "413", "429", "503"} <= set(
        operation["responses"]
    )


@pytest.mark.parametrize("actor", ["another_writer", "owner"])
async def test_图片按账号隔离__用别人的编号上传(
    app: FastAPI,
    postgres_url: str,
    author: httpx.AsyncClient,
    db_session: AsyncSession,
    bucket: Any,
    actor: str,
) -> None:
    await add_writer(db_session, WRITER)
    open_writing_in(app)
    await add_writer(db_session, WRITER_B)
    media_id = uuid.uuid4()
    async with admin_client(postgres_url, app=app, sub=WRITER) as writer:
        assert (await _put(writer, png(20, 10), media_id)).status_code == 201
    key = f"media/{media_id.hex}.png"
    stored = bucket.get_object(Bucket=BUCKET, Key=key)["Body"].read()

    async with admin_client(postgres_url, app=app, sub=WRITER_B) as another:
        other = another if actor == "another_writer" else author
        response = await _put(other, png(30, 40), media_id)

    _assert_problem(response, 409, "id_in_use")
    assert "url" not in response.json()
    assert "/media/" not in response.text
    assert _keys(bucket) == [key]
    assert bucket.get_object(Bucket=BUCKET, Key=key)["Body"].read() == stored
    row = await db_session.get_one(Media, media_id)
    assert (row.user_id, row.width, row.height) == (WRITER, 20, 10)


def _store(app: FastAPI) -> DraftStore:
    state = app.state
    return DraftStore(state.session_factory, state.storage, state.clock, state.reader_memory, SITE)


async def test_图片按账号隔离__代存图片编号被别人占了(
    app: FastAPI, postgres_url: str, author: httpx.AsyncClient, db_session: AsyncSession
) -> None:
    await add_writer(db_session, WRITER)
    open_writing_in(app)
    data = png(20, 10)
    taken = package_media_id(data)
    async with admin_client(postgres_url, app=app, sub=WRITER) as writer:
        assert (await _put(writer, data, taken)).status_code == 201
    package = _package()

    outcome = await _store(app).store(package)

    assert (outcome.status, outcome.post_id) == ("saved", post_id(package))
    mine = package_media_id(data, 1)
    assert (await db_session.get_one(Media, mine)).user_id is None
    assert (await db_session.get_one(Media, taken)).user_id == WRITER
    draft = (await author.get(f"/api/v1/admin/posts/{outcome.post_id}")).json()
    assert mine.hex in draft["bodyMarkdown"]
    assert taken.hex not in draft["bodyMarkdown"]


async def test_图片按账号隔离__代存图片编号被别人占了仍计入限额(
    app: FastAPI,
    postgres_url: str,
    author: httpx.AsyncClient,
    db_session: AsyncSession,
    bucket: Any,
) -> None:
    await add_writer(db_session, WRITER)
    open_writing_in(app)
    first, second = png(20, 10), png(30, 40)
    async with admin_client(postgres_url, app=app, sub=WRITER) as writer:
        assert (await _put(writer, first, package_media_id(first))).status_code == 201
    # the owner has room for one more today, and the package needs two
    await _add(db_session, *(_row() for _ in range(49)))
    package = _package("![一]({{a}})\n![二]({{b}})\n", {"a": first, "b": second})

    outcome = await _store(app).store(package)

    assert [error["code"] for error in outcome.errors] == ["daily_limit"]
    assert await _count(db_session) == 50
    assert len(_keys(bucket)) == 1

"""The size, the ranges and the counting of an export (fix-export-repeat-download)."""

from __future__ import annotations

import asyncio
import uuid
from collections.abc import AsyncGenerator
from datetime import UTC, datetime, timedelta

import pytest

from app.content.author_data import export
from app.content.author_data.downloads import ExportCounts
from app.content.media.models import Media
from app.core.quota import ByteBudget
from app.core.quota.slots import Turns
from app.core.storage import ObjectStorage

_T = datetime(2030, 1, 1, tzinfo=UTC)


def _after(seconds: float) -> datetime:
    return _T + timedelta(seconds=seconds)


def _image(size: int) -> Media:
    return Media(id=uuid.uuid4(), ext="png", width=4, height=3, size_bytes=size)


async def test_导出可续传__写明的大小与打包结果一致(monkeypatch: pytest.MonkeyPatch) -> None:
    texts = [
        export.Document("posts/中文-é.md", "正文".encode()),
        export.Document("drafts/empty.md", b""),
        export.Document("profile.json", b"{}"),
    ]
    images = [_image(0), _image(100), _image(200 * 1024)]
    stored = iter(bytes(media.size_bytes) for media in images)

    async def get(_: str) -> bytes:
        return next(stored)

    storage = ObjectStorage(None, endpoint_url=None, region="ap-southeast-1")
    monkeypatch.setattr(storage, "get", get)
    memory = ByteBudget(1024 * 1024, wait_seconds=1)

    made = b"".join([p async for p in export.zip_stream(texts, images, storage, memory, _T)])

    assert export.length(texts, images) == len(made)


def test_导出可续传__太大时不写大小() -> None:
    assert export.length([], [_image(2_147_483_647)]) is None
    assert export.length([export.Document(str(i), b"") for i in range(65_536)], []) is None


def test_导出自己的内容__内容摘要随内容变化() -> None:
    image = _image(3)
    texts = [export.Document("a", b"bc")]
    same = export.digest(texts, [image])

    assert export.digest([export.Document("a", b"bc")], [image]) == same
    assert export.digest([export.Document("ab", b"c")], [image]) != same
    assert export.digest(texts, []) != same
    assert export.digest(texts, [_image(3)]) != same


@pytest.mark.parametrize(
    ("header", "span"),
    [
        (None, None),
        ("bytes=0-0", (0, 0)),
        ("bytes=10-", (10, 99)),
        ("bytes=10-1000", (10, 99)),
        ("bytes=-10", (90, 99)),
        ("bytes=-1000", (0, 99)),
        ("bytes=5-4", None),
        ("bytes=0-1,3-4", None),
        ("bytes=-", None),
        ("items=0-1", None),
        ("bytes=a-b", None),
        ("bytes=" + "9" * 5000 + "-", None),
    ],
)
def test_导出可续传__范围的写法(header: str | None, span: tuple[int, int] | None) -> None:
    assert export.byte_range(header, 100) == span


@pytest.mark.parametrize("header", ["bytes=100-", "bytes=200-300", "bytes=-0"])
def test_导出可续传__范围超出文件(header: str) -> None:
    with pytest.raises(export.RangeNotSatisfiable):
        export.byte_range(header, 100)


@pytest.mark.parametrize(("start", "end"), [(0, 9), (2, 4), (3, 3), (4, 8), (9, 9)])
async def test_导出可续传__只发要的那段并关闭来源(start: int, end: int) -> None:
    closed = []

    async def source() -> AsyncGenerator[bytes]:
        try:
            for piece in (b"012", b"345", b"678", b"9"):
                yield piece
        finally:
            closed.append(True)

    sent = b"".join([piece async for piece in export.part_of(source(), start, end)])

    assert sent == b"0123456789"[start : end + 1]
    assert closed == [True]


def test_同一份导出只算一次__十五分钟与三十次() -> None:
    counts = ExportCounts()

    assert counts.claim("a", "d", _T, spend=False) == _T
    for _ in range(30):
        assert counts.claim("a", "d", _after(1), spend=True) == _T
    assert counts.held("a", "d", _after(1)) is None
    assert counts.claim("a", "d", _after(2), spend=True) == _after(2)
    assert counts.held("a", "d", _after(901)) == _after(2)
    assert counts.held("a", "other", _after(3)) is None
    assert counts.held("a", "d", _after(902)) is None
    assert counts.claim("a", "d", _after(902), spend=True) == _after(902)
    assert counts.claim("a", "e", _after(903), spend=True) == 86400 - 903


def test_同一份导出只算一次__过期与注销时忘掉打开的那份() -> None:
    counts = ExportCounts()
    counts.claim("a", "d", _T, spend=True)
    counts.claim("b", "d", _after(600), spend=True)

    counts.expire(_after(900))
    assert set(counts._open) == {"b"}
    counts.drop("b")
    assert not counts._open
    assert set(counts._counters) == {"a"}


def test_同一份导出只算一次__哪一份的请求次数用完() -> None:
    counts = ExportCounts()
    assert not counts.spent("a", "d", _T)
    for _ in range(29):
        counts.claim("a", "d", _T, spend=True)
    assert not counts.spent("a", "d", _T)
    counts.claim("a", "d", _T, spend=True)

    assert counts.spent("a", "d", _after(899))
    assert not counts.spent("a", "other", _T)
    assert not counts.spent("b", "d", _T)
    assert not counts.spent("a", "d", _after(900))


@pytest.mark.parametrize(
    ("length", "ranged"), [(67_108_864, True), (67_108_865, False), (None, False)]
)
def test_导出可续传__只有不超过上限才分段(length: int | None, ranged: bool) -> None:
    assert export.ranged(length) is ranged


async def test_导出不挤占别人__放弃等待不留下记录也不占名额() -> None:
    turns = Turns(1, wait_seconds=10)
    assert await turns.enter("a")
    waiting = asyncio.create_task(turns.enter("a"))
    await asyncio.sleep(0)
    waiting.cancel()
    await asyncio.wait([waiting])
    turns.leave("a")

    assert not turns._keys
    assert await turns.enter("a")

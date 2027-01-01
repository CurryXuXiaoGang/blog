"""The export holds one image at a time (design D8)."""

from __future__ import annotations

import sys
import uuid
from datetime import UTC, datetime

import pytest

from app.content.author_data.export import zip_stream
from app.content.media.models import Media
from app.core.quota import ByteBudget
from app.core.storage import ObjectStorage


# one that is sent whole and one that is sent in slices
@pytest.mark.parametrize("size", [100, 200 * 1024])
async def test_导出自己的内容__导出内容_内存里同时只有一张图(
    size: int, monkeypatch: pytest.MonkeyPatch
) -> None:
    images = [
        Media(id=uuid.uuid4(), ext="png", width=4, height=3, size_bytes=size) for _ in range(3)
    ]
    read: list[bytes] = []
    holders: list[int] = []

    async def get(key: str) -> bytes:
        if read:
            # who else still holds the image read before this one
            holders.append(sys.getrefcount(read[-1]))
        read.append(bytes(bytearray(size)))
        return read[-1]

    storage = ObjectStorage(None, endpoint_url=None, region="ap-southeast-1")
    monkeypatch.setattr(storage, "get", get)
    memory = ByteBudget(10 * size, wait_seconds=1)
    only_the_list = [bytes(bytearray(size))]
    alone = sys.getrefcount(only_the_list[-1])

    async for _ in zip_stream([], images, storage, memory, datetime(2026, 12, 1, tzinfo=UTC)):
        pass

    assert holders == [alone, alone]

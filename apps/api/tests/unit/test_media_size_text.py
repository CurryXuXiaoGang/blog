"""How an amount of stored image data is written for the author (design D28)."""

from __future__ import annotations

import pytest

from app.content.media.service import size_text

_MB = 1024**2
_GB = 1024**3


@pytest.mark.parametrize(
    ("size", "text"),
    [
        (0, "0 MB"),
        (_MB - 1, "0 MB"),
        (120 * _MB, "120 MB"),
        (_GB - 1, "1023 MB"),
        (_GB, "1.00 GB"),
        # 1.05 GB is not a whole number of bytes: one short of it, and the first beyond it
        (_GB + _GB // 20, "1.04 GB"),
        (_GB + _GB // 20 + 1, "1.05 GB"),
        (2 * _GB - 1, "1.99 GB"),
        (2 * _GB, "2.00 GB"),
    ],
)
def test_上传上限__用量不到1GB写整数MB否则两位小数GB(size: int, text: str) -> None:
    assert size_text(size) == text

"""Which images of this site a post's text refers to (design D10)."""

from __future__ import annotations

import uuid

import pytest

from app.content.media.service import local_media_ids

_ONE = uuid.UUID(int=1)
_TWO = uuid.UUID(int=2)


def _address(media_id: uuid.UUID) -> str:
    return f"/media/{media_id.hex}-20x10.png"


@pytest.mark.parametrize(
    "body",
    [
        f"![树]({_address(_ONE)})",
        f'![树]({_address(_ONE)} "标题")',
        f'<img src="{_address(_ONE)}">',
        f"[看图]: {_address(_ONE)}",
        _address(_ONE),
    ],
    ids=["图片语法", "带标题", "img标签", "引用式", "单独一行"],
)
def test_发布时图片必须在__认得出本站图片的各种写法(body: str) -> None:
    assert local_media_ids(body) == {_ONE}


def test_发布时图片必须在__多张与重复() -> None:
    body = f"![]({_address(_ONE)}) ![]({_address(_TWO)}) ![]({_address(_ONE)})"

    assert local_media_ids(body) == {_ONE, _TWO}


@pytest.mark.parametrize(
    "body",
    [
        f"![](https://example.com{_address(_ONE)})",
        f"![](https://example.com/a{_address(_ONE)})",
        "![](/media/abc-20x10.png)",
        f"编号写成 /media/{_ONE.hex} 不算地址",
    ],
    ids=["外部图片", "外部图片子目录", "编号不全", "只有编号"],
)
def test_发布时图片必须在__别处的地址不算(body: str) -> None:
    assert local_media_ids(body) == set()

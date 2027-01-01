"""Which images of this site a post's text refers to (design D10)."""

from __future__ import annotations

import uuid

import pytest

from app.content.media.repositories import reference
from app.content.media.service import local_media_ids, mentioned_media_ids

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


@pytest.mark.parametrize(
    "body",
    [
        f"![树]({_address(_ONE)})",
        f"![](https://example.com/a{_address(_ONE)})",
        f"编号写成 /media/{_ONE.hex} 也算",
        f"`{_address(_ONE)}`",
        f"<!-- /media/{_ONE.hex} -->",
        f"/media/media/{_ONE.hex}",
        # more digits than an id has: the search for a reference still finds the id in front
        f"/media/{_ONE.hex}0",
    ],
    ids=["图片语法", "完整网址", "只有编号", "代码", "注释", "目录重复", "多一位"],
)
def test_提交的图片必须都在__公开读图认得的写法都算(body: str) -> None:
    assert reference(_ONE) in body
    assert mentioned_media_ids(body) == {_ONE}


def test_提交的图片必须都在__多张紧挨着也都算() -> None:
    assert mentioned_media_ids(reference(_ONE) + reference(_TWO)) == {_ONE, _TWO}


_LETTERED = uuid.UUID(int=0xABC)


@pytest.mark.parametrize(
    "body",
    [
        f"/media/{_LETTERED.hex.upper()}",
        f"/MEDIA/{_LETTERED.hex}",
        f"/media/{_LETTERED}",
        "/media/abc",
    ],
    ids=["大写编号", "大写路径", "带连字符", "编号不全"],
)
def test_提交的图片必须都在__公开读图不认的写法不算(body: str) -> None:
    assert reference(_LETTERED) not in body
    assert mentioned_media_ids(body) == set()

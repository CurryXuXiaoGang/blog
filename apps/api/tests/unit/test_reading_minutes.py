from __future__ import annotations

import pytest

from app.content.services import reading_minutes


def test_阅读时长__中英混合() -> None:
    # 600 / 400 + 200 / 200 = 2.5, rounded up
    assert reading_minutes("汉" * 600 + " word" * 200) == 3


@pytest.mark.parametrize("body", ["汉" * 10, ""])
def test_阅读时长__极短与空正文(body: str) -> None:
    assert reading_minutes(body) == 1


@pytest.mark.parametrize(
    "noise",
    [
        "[](https://example.com/" + "seg/" * 300 + ")",
        "![](/img/" + "seg/" * 300 + "a.png)",
        "[](https://en.wikipedia.org/wiki/A_(b)" + "/seg" * 300 + ")",
        "https://example.com/" + "seg/" * 300,
        "<https://example.com/" + "seg/" * 300 + ">",
        '<span class="' + "seg " * 300 + '"></span>',
    ],
    ids=["link", "image", "parentheses", "bare-url", "autolink", "html-tag"],
)
def test_阅读时长__链接与图片地址和HTML标签不计(noise: str) -> None:
    assert reading_minutes("汉" * 800 + " " + noise) == 2


@pytest.mark.parametrize(
    ("body", "minutes"),
    [
        # 800 characters in all, the one before the address included
        ("见 https://example.com" + "汉" * 799, 2),
        # three numbers push 800 characters just past two minutes
        ("1 < 2 " + "汉" * 800 + " 3 > 2", 3),
        # "<n" and "<b" look like the start of a tag; a much later ">" must not close it
        ("当 i<n 时\n" + "汉" * 2000 + "\n\n> 引用", 6),
        ("`a<b`" + "汉" * 2000 + "x -> y", 6),
    ],
    ids=["text-after-url", "less-than-sign", "blockquote-after-less-than", "arrow-after-code"],
)
def test_阅读时长__地址和尖括号不吞掉正文(body: str, minutes: int) -> None:
    assert reading_minutes(body) == minutes

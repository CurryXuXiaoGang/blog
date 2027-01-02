"""Which images of a post's text may stand for it in a list (design D6, D7, D10, D11)."""

from __future__ import annotations

import asyncio
import threading
import time
import uuid
from collections import OrderedDict
from typing import cast

import pytest
from sqlalchemy.ext.asyncio import AsyncSession

from app.content.media import service
from app.content.media.service import cover_candidates, cover_urls

_HIDDEN = uuid.UUID(int=0xA)
_SHOWN = uuid.UUID(int=0xB)


def _address(media_id: uuid.UUID, ext: str = "png") -> str:
    return f"/media/{media_id.hex}-20x10.{ext}"


def _image(media_id: uuid.UUID) -> str:
    return f"![树]({_address(media_id)})"


def _ids(body: str) -> list[uuid.UUID]:
    return [media_id for _, media_id in cover_candidates(body)]


_A, _B = _address(_HIDDEN), _image(_SHOWN)


@pytest.mark.parametrize(
    "body",
    [
        f"![a]({_A})",
        f'![a]({_A} "标题")',
        f"![a](<{_A}>)",
        f"![a [b] c]({_A})",
        f'<img src="{_A}">',
        f"<img alt='a > b' src='{_A}' />",
        f'<IMG SRC="{_A}">',
        f"[![a]({_A})](https://example.com)",
        f'<div>\n<img src="{_A}">\n</div>',
        f"> ![a]({_A})",
        f"- 一项 ![a]({_A})",
        f"一段\n    ![a]({_A})",
    ],
    ids=[
        "图片语法",
        "带标题",
        "尖括号",
        "替代文字带括号",
        "img标签",
        "单引号",
        "大写标签",
        "带链接的图",
        "块里的img",
        "引用块",
        "列表",
        "段落续行",
    ],
)
def test_列表里的小图__只认图片写法(body: str) -> None:
    assert cover_candidates(body) == [(_A, _HIDDEN)]


@pytest.mark.parametrize(
    "body",
    [
        f"[a]({_A})",
        _A,
        f"[a]: {_A}",
        f'[a]: /x "![a]({_A})"',
        f"![a](https://example.com{_A})",
        f"![a](https://blog.curryxu.com{_A})",
        f"![a](//example.com{_A})",
        f"![a](/x{_A})",
        f"![a]({_A}.exe)",
        f"![a](/media/{_HIDDEN.hex}-thumb.jpg)",
        f'<a href="{_A}">a</a>',
        f'<img data-src="{_A}">',
        f'<a title="![a]({_A})">a</a>',
        f'[a](/x "![a]({_A})")',
        f"![{_image(_HIDDEN)}](https://example.com/x.png)",
        f"\\![a]({_A})",
        f'\\<img src="{_A}">',
    ],
    ids=[
        "普通链接",
        "裸地址",
        "引用定义",
        "引用定义的标题",
        "外站",
        "本站域名",
        "省略协议",
        "更长的路径",
        "别的扩展名",
        "小图地址",
        "链接标签",
        "别的属性",
        "标签属性里",
        "链接标题里",
        "替代文字里",
        "转义的叹号",
        "转义的尖括号",
    ],
)
def test_列表里的小图__别的写法不算(body: str) -> None:
    assert cover_candidates(body) == []


@pytest.mark.parametrize(
    "hidden",
    [
        f"```\n{_image(_HIDDEN)}\n```",
        f"~~~md\n{_image(_HIDDEN)}\n~~~",
        f"````\n```\n{_image(_HIDDEN)}\n````",
        f"```\n~~~\n{_image(_HIDDEN)}\n```",
        f"> ```\n> {_image(_HIDDEN)}\n> ```",
        f"- ```\n  {_image(_HIDDEN)}\n  ```",
        f"1. 一项\n\n   ```\n   {_image(_HIDDEN)}\n   ```",
        f"```\n    ```\n{_image(_HIDDEN)}\n```",
        f"`{_image(_HIDDEN)}`",
        f"``a ` {_image(_HIDDEN)}``",
        f"`跨行\n{_image(_HIDDEN)}\n`",
        f'`<img src="{_A}">`',
        f"- a `\n- `{_image(_HIDDEN)}`",
        f"    {_image(_HIDDEN)}",
        f"\t{_image(_HIDDEN)}",
        f"    第一行\n\n    {_image(_HIDDEN)}",
        f"# 标题\n    {_image(_HIDDEN)}",
        f">     {_image(_HIDDEN)}",
        f"<!-- {_image(_HIDDEN)} -->",
        f"<!--\n\n{_image(_HIDDEN)}\n\n-->",
        f"前 <!-- {_image(_HIDDEN)} --> 后",
        f'<div><!-- <img src="{_A}"> --></div>',
        f"<pre>\n{_image(_HIDDEN)}\n</pre>",
        f"<div>\n{_image(_HIDDEN)}\n</div>",
        f'<script>\n\n<img src="{_A}">\n</script>',
        f'<style>\n<img src="{_A}">\n</style>',
        f'<template><img src="{_A}"></template>',
    ],
)
def test_列表里的小图__代码与注释里的不算(hidden: str) -> None:
    assert _ids(f"{hidden}\n\n{_B}") == [_SHOWN]


@pytest.mark.parametrize(
    "body",
    [
        f"```\n{_image(_HIDDEN)}",
        f"~~~\n{_image(_HIDDEN)}\n```\n\n{_image(_HIDDEN)}",
        f"<!--\n{_image(_HIDDEN)}",
        f"文字 <!-- {_image(_HIDDEN)}",
        f'<script>\n<img src="{_A}">',
    ],
    ids=["反引号围栏", "波浪围栏", "注释", "行中注释", "脚本"],
)
def test_列表里的小图__没闭合的代码与注释到结尾都不算(body: str) -> None:
    assert cover_candidates(f"{_B}\n\n{body}") == [(_address(_SHOWN), _SHOWN)]


@pytest.mark.parametrize(
    "before",
    [
        "一个 ` 落单",
        "\\`",
        "> ```\n> 引用里没闭合",
        "```a`b```",
        "a < b <- c",
        "[没闭合 ](",
        "![x](",
    ],
)
def test_列表里的小图__落单的记号后面的图仍算(before: str) -> None:
    assert _ids(f"{before}\n\n{_B}") == [_SHOWN]


def test_列表里的小图__按次序去重且只看前五张() -> None:
    ids = [uuid.UUID(int=n) for n in range(9, 2, -1)]
    body = "\n".join([_image(ids[0]), *(_image(media_id) for media_id in ids)])

    assert _ids(body) == ids[:5]


def test_列表里的小图__两种写法按位置合在一起() -> None:
    first, second, third = (uuid.UUID(int=n) for n in (3, 2, 1))
    # blank lines: Markdown right under a line of HTML is shown as written
    body = (
        f'<img src="{_address(first, "jpg")}">\n\n{_image(second)}\n\n<img src="{_address(third)}">'
    )

    assert _ids(body) == [first, second, third]


# the most an author's request body can hold (app/core/admin.py)
_LONGEST = 1024 * 1024


@pytest.mark.parametrize(
    "unit",
    [
        "[",
        "![",
        "](",
        "[](",
        "![](<",
        '[](a "',
        "[](a '",
        "[](a (",
        "[](a ",
        "[]( ",
        "`",
        "` `` ",
        "\\",
        "<",
        "<a ",
        '<a x="',
        "<a x='<b y=\"",
        "<a x ",
        "<a x= ",
        "</a ",
        "<http:",
        "<!--",
        "<!-- -->",
        "<script>",
        "<template></template>",
        "> ",
        "- ",
        "1. ",
        "    ",
        "> ```\n",
        "<div>\n\n",
        "[a]: ",
        "<a \n",
        "(",
        "[\n",
    ],
)
def test_生成小图不拖垮站点__很长的正文找图也很快(unit: str) -> None:
    for body in (unit * (_LONGEST // len(unit)), "x " + unit * (_LONGEST // len(unit))):
        started = time.process_time()
        cover_candidates(body)
        assert time.process_time() - started < 10


@pytest.mark.parametrize(
    "hidden",
    [
        f"> - ```\n>   {_image(_HIDDEN)}\n>   ```",
        f"> 1. ~~~\n>    {_image(_HIDDEN)}\n>    ~~~",
        f"- a\n    ```\n    {_image(_HIDDEN)}\n\n    {_image(_HIDDEN)}\n    ```",
        f"1. a\n    ```\n    x\n\n    {_image(_HIDDEN)}\n    ```",
        f"1. a\n\n    > ```\n    > {_image(_HIDDEN)}\n    > ```",
        f"1. step\n\n       {_image(_HIDDEN)}",
        f"- a\n\n      {_image(_HIDDEN)}",
        f"- a\n\nb\n\n    {_image(_HIDDEN)}",
        f"- - -\n    {_image(_HIDDEN)}",
        f"-\n\n    {_image(_HIDDEN)}",
        f"1.      \n\n    {_image(_HIDDEN)}",
        f"> -\n>\n>     {_image(_HIDDEN)}",
        f"> 1.      \n>\n>     {_image(_HIDDEN)}",
        f"- a\n\n  -\n\n      {_image(_HIDDEN)}",
        f"- * * *\n\n      {_image(_HIDDEN)}",
        f"* - - -\n\n      {_image(_HIDDEN)}",
        f"- * - - -\n\n        {_image(_HIDDEN)}",
    ],
)
def test_列表里的小图__列表里的代码不算(hidden: str) -> None:
    assert _ids(f"{hidden}\n\n{_B}") == [_SHOWN]


@pytest.mark.parametrize(
    "body",
    [
        f"1. step\n\n    {_B}",
        f"- step\n  - sub\n\n    {_B}",
        f"1. step\n   - sub\n\n    {_B}",
        f"1. step\n   - sub\n\n       {_B}",
        f"> - step\n>\n>     {_B}",
        f"-\n  a\n\n    {_B}",
        f"-\n\n- b\n\n    {_B}",
    ],
)
def test_列表里的小图__列表项后面段落里的图算(body: str) -> None:
    assert _ids(body) == [_SHOWN]


@pytest.mark.parametrize(
    "before",
    ["List<Title> 的写法", "写一个 <style> 标签", "## 关于 <textarea>", "- 用 <script> 引入"],
)
def test_列表里的小图__句子里提到的标签不挡后面的图(before: str) -> None:
    assert _ids(f"{before}\n\n{_B}") == [_SHOWN]


def test_列表里的小图__句子里的template到闭合前都不算() -> None:
    body = f"a <template>\n\n{_image(_HIDDEN)}\n\n</template>\n\n{_B}"

    assert _ids(body) == [_SHOWN]


@pytest.mark.parametrize(
    "body",
    [
        "- " * 200_000 + "a" + "\n" * 600_000,
        "> " + "- " * 200_000 + "a\n" + ">\n" * 300_000,
        "- " * 100_000 + "a\n" + " " * 200_000 + "b\n" + (" " * 1000 + "c\n") * 600,
        "".join(" " * n + "- a\n" for n in range(0, 2800, 2))[: _LONGEST // 2],
        "- a\n" + "b\n" * 500_000,
    ],
    ids=["深列表空行", "引用里深列表", "深列表长缩进", "逐级缩进", "续行"],
)
def test_生成小图不拖垮站点__很深的列表找图也很快(body: str) -> None:
    started = time.process_time()
    cover_candidates(body[:_LONGEST])
    assert time.process_time() - started < 10


async def test_生成小图不拖垮站点__读存储的线程占满时列表照常找图() -> None:
    loop, release = asyncio.get_running_loop(), threading.Event()
    # more than the default pool ever has threads (bucket reads run there)
    stuck = [loop.run_in_executor(None, release.wait, 30) for _ in range(64)]
    try:
        async with asyncio.timeout(5):
            covers = await cover_urls(
                cast(AsyncSession, None), [(None, "正文")], public_site_url="https://example.com"
            )
    finally:
        release.set()
        await asyncio.gather(*stuck)

    assert covers == [None]


async def test_生成小图不拖垮站点__同样的正文只找一次图(monkeypatch: pytest.MonkeyPatch) -> None:
    scanned: list[str] = []

    def scan(body: str) -> list[tuple[str, uuid.UUID]]:
        scanned.append(body)
        return []

    monkeypatch.setattr(service, "cover_candidates", scan)
    monkeypatch.setattr(service, "_scanned", OrderedDict())
    monkeypatch.setattr(service, "_MAX_SCANNED", 2)

    async def ask(*bodies: str) -> None:
        posts = [(None, body) for body in bodies]
        await cover_urls(cast(AsyncSession, None), posts, public_site_url="https://example.com")

    await ask("甲", "乙")
    await ask("甲", "乙")
    assert scanned == ["甲", "乙"]
    # an edited text is another text, and the one asked for longest ago makes room
    await ask("甲", "甲改")
    await ask("甲", "甲改", "乙")
    assert scanned == ["甲", "乙", "甲改", "乙"]

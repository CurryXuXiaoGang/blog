import contextlib
import gc
import re
import time
from collections.abc import Iterator

import pytest

from app.content.search.budget import CpuBudget, OverBudgetError
from app.content.search.plain import plain_text as _plain_text
from app.content.search.related import features
from app.content.search.text import (
    Segment,
    mark,
    matches,
    snippet,
    term_patterns,
)


def plain_text(markdown: str) -> str:
    return _plain_text(markdown, CpuBudget(20))


# The timing tests count their limits in runs of `_ruler`, not in seconds, so that a slower
# machine is allowed longer and a slower parser is not.
_RULER_LINE = "see [the docs](/a) and `code` with **bold** words, item 42. " * 20
_RULER_WORD = re.compile(r"[a-z]+|\d+")
# a run takes about 0.05 s on a fast core
_STOP_RULERS = 8  # how far past its budget of 0.1 s a parse may run before it stops
_PARSE_RULERS = 30  # for each 100 KB; design D16 allows 2 s for a whole post


class _Piece:
    def __init__(self, text: str) -> None:
        self.text = text

    def size(self) -> int:
        return len(self.text)


def _ruler() -> float:
    """CPU seconds this thread now needs for a fixed piece of work, none of it the app's."""
    started = time.thread_time()
    pieces: list[_Piece] = []
    for _ in range(600):
        pieces += [_Piece(found.group()) for found in _RULER_WORD.finditer(_RULER_LINE)]
    assert sum(piece.size() for piece in pieces) > 0
    return time.thread_time() - started


@pytest.fixture
def old_objects_left_out() -> Iterator[None]:
    """Keep a collection while timing from walking what earlier tests left alive."""
    gc.freeze()
    try:
        yield
    finally:
        gc.unfreeze()


@pytest.mark.parametrize(
    ("query", "expected"),
    [("缓", True), ("缓存", True), ("存缓", False)],
)
def test_匹配规则__中文一个字与两个字(query: str, expected: bool) -> None:
    assert matches(term_patterns(query), "缓存失效") is expected


@pytest.mark.parametrize(
    ("query", "expected"),
    [
        ("react", True),
        ("eac", True),
        ("用react开发", True),
        ("React 开发", True),
        ("React Python", False),
    ],
)
def test_匹配规则__英文与中英混合(query: str, expected: bool) -> None:
    assert matches(term_patterns(query), "用 React 开发") is expected


def test_匹配规则__全部词可以分在标题摘要正文() -> None:
    patterns = term_patterns("React 缓存 数据库")

    assert matches(patterns, "用 React 开发", "缓存失效", "读取数据库")
    assert not matches(patterns, "用 React 开发", "缓存失效", "")


@pytest.mark.parametrize("query", ["C++", "(", ".*"])
def test_匹配规则__标点与符号按原样匹配(query: str) -> None:
    patterns = term_patterns(query)

    assert matches(patterns, f"示例 {query} 示例")
    assert not matches(patterns, "示例 C 示例")


def test_结果的排序与显示__命中的字标出且重叠区间合并() -> None:
    assert mark(term_patterns("aba bab"), "x abab y") == [
        Segment("x ", False),
        Segment("abab", True),
        Segment(" y", False),
    ]


def test_结果的排序与显示__正文很长时的片段() -> None:
    body = "长" * 2999 + "火星" + "长" * 2000

    segments = snippet(term_patterns("火星"), body, "摘要")

    text = "".join(segment.text for segment in segments)
    assert len(text) <= 100
    assert text.startswith("…")
    assert text.endswith("…")
    assert [segment.text for segment in segments if segment.hit] == ["火星"]


def test_结果的排序与显示__片段末尾被截断的命中仍标出() -> None:
    body = "火星" + "长" * 92 + "数据库" + "长" * 10

    segments = snippet(term_patterns("火星 数据库"), body, "摘要")

    assert segments[-2:] == [Segment("数据", True), Segment("…", False)]


def test_结果的排序与显示__正文没命中时取摘要开头() -> None:
    summary = "火星" + "长" * 200

    segments = snippet(term_patterns("火星"), "正文", summary)

    assert segments == [Segment("火星", True), Segment("长" * 94, False), Segment("…", False)]
    assert snippet(term_patterns("火星"), "正文", "短摘要") == [Segment("短摘要", False)]


_BODY = """## 示例

```java
List<String> names; <!-- x -->
```

见[官方文档](https://example.com/zzz)与 ![示例树林](/media/abc123.webp)

<!-- 内部备忘 -->
"""


def test_按读者看到的文字匹配__图片描述里的尖括号搜得到而注释搜不到() -> None:
    found = plain_text("![List<String> 的示意图<!-- 内部备忘 -->](/media/x.webp)")

    assert matches(term_patterns("List<String>"), found)
    assert not matches(term_patterns("内部备忘"), found)


@pytest.mark.parametrize("query", ["List<String>", "官方文档", "示例树林", "<!-- x -->"])
def test_按读者看到的文字匹配__代码与描述能搜到(query: str) -> None:
    assert matches(term_patterns(query), plain_text(_BODY))


@pytest.mark.parametrize("query", ["zzz", "abc123", "内部备忘", "java"])
def test_按读者看到的文字匹配__地址与注释搜不到(query: str) -> None:
    assert not matches(term_patterns(query), plain_text(_BODY))


@pytest.mark.parametrize(
    "body",
    [
        "<script>zzz</script>",
        '<SCRIPT type="text/javascript">\nzzz\n</Script >',
        "<style>\n.zzz {}\n</style>",
        "<script>\nzzz",
        "<!-- zzz",
        "<!--\n```\nzzz\n```\n-->",
        "[r]: https://example.com/zzz",
        '[r]: /zzz "zzz"',
        "> [r]:\n> /media/zzz.png\n> 'zzz'",
        "- [r]: <a zzz>",
        "[x][zzz]\n\n[zzz]: /a",
        "https://example.com/zzz",
        "HTTPS://EXAMPLE.COM/zzz",
        "www.example.com/zzz",
        "<https://example.com/zzz>",
        "<someone@zzz.example>",
        "[x](https://en.wikipedia.org/wiki/A_(b_(c))_zzz)",
        "[x](<a )zzz>)",
        '[x](/a "t ) zzz")',
        "[x](\n/zzz\n)",
        "[![i](/zzz.png)](/zzz)",
        '<a href="/zzz">x</a>',
        '<img\n  src="/zzz.png">',
        '<span title="`">x</span> <!-- zzz --> `',
        "<![CDATA[zzz]]>",
        "`a\n\n<!-- zzz -->`",
        "- a ` b\n- <!-- zzz --> `",
        "\\` <!-- zzz --> `",
        "```a``` <!-- zzz -->",
        "- ```\n  code\n  ```\n\n<!-- zzz -->",
        "> ```\n> code\n\n<!-- zzz -->",
        "- a\n\n  ```\n  code\n\n<!-- zzz -->",
        "<div>\n```\n<!-- zzz -->\n```\n</div>",
        "<div>`<!-- zzz -->`</div>",
        "<DETAILS>\n<summary>x</summary>\n`<a href=/zzz>`",
        "</div zzz>",
        "文\n\u3000\n    <!-- zzz -->",
        "<div>\n\u3000\n`<!-- zzz -->`\n</div>",
        "文 <!--\nzzz --> 尾",
        "文\n<!--\n\nzzz\n\n-->",
        "`\n<br/>\n`<!-- zzz -->`",
        "` q\n2. `<!-- zzz -->`",
        "`\n| q |\n`<!-- zzz -->`",
        "> `\n> q\n> `<!-- zzz -->`",
        "` q\n\t|---|\n`<!-- zzz -->`",
        "1. a `\n2. <!-- zzz --> `",
        "->\n-|\n</script>\n\\<!-- zzz -->",
        "[^a]:       <!-- zzz -->\n[^a]",
        "[^a]: zzz\n</div>\n[^a]",
        "<span>\n[^a]: <script>\nzzz",
        "|\n    [^a]: <!-- x\nzzz -->`",
        "> - ```\n    [^a]\n[^a]:    <b>zzz</b>",
        "---\n\t![x](/x.png)\n</pre>\n`<!-- zzz -->`",
        "[^a]\n\n[^a]: 一\n[^a]: zzz",
        "[^a]\n\n[^a]: [^a]: zzz",
        "[^a]\n\n[^a]: 一\n\n    [^b]: zzz",
        "# q\n    [^a]: q\n\n[^a]: zzz",
        "> x\n<span>\n>`<!-- zzz -->`",
        "- x\n<span>\n      <!-- zzz",
        'q\n-       </div>\n<a href="/q">\n`<!-- zzz -->`',
        "> - [r]: /zzz",
        "1. 2. [r]: /zzz",
        "- > - [r]: /zzz",
        "  ```\ncode\n```\n\n<!-- zzz -->\n\n正文 [x](/zzz)",
        " ```js\nconst a = 1\n```\n\n<!-- zzz -->\n",
        "- a\n    ```\n    code\n  ```\n  <!-- zzz -->\n",
        "[^a]: 未引用 zzz",
        "`[^a]`\n\n[^a]: 未引用 zzz\n\n    续 zzz",
        '[//]: # "zzz \\" 备忘"',
        "- a\n\n      x\n\n  <!-- zzz -->",
        "- a\nb\n\n  <!-- zzz -->",
        "文\n    <!-- zzz -->",
        "- a\n\n    <!-- zzz -->",
        "[^a]\n\n[^a]: x\n\n    <!-- zzz -->",
        "文\n\n<!-- zzz",
        "> <!-- zzz",
        "<span>\n`<!-- zzz -->`",
        "<div>\n\\<!-- zzz -->",
        "> <div>`<!-- zzz -->`</div>",
        "- <div>`<!-- zzz -->`</div>",
    ],
)
def test_按读者看到的文字匹配__地址与注释的各种写法搜不到(body: str) -> None:
    assert "zzz" not in plain_text(body).lower()


@pytest.mark.parametrize(
    ("body", "text"),
    [
        ("# 标题\n\n> - **粗**与 _斜_ 和~~删~~与~删~", "标题 粗与 斜 和删与删"),
        ("1. 见[官方文档](/a)后", "见官方文档后"),
        ("[官方文档][r]与[`List`](/a)\n\n[r]: /b", "官方文档与List"),
        ("| a | b |\n| --- | :-: |\n| c | d |", "a b c d"),
        ("snake_case 与 `a*b_` 与 \\*星\\*", "snake_case 与 a*b_ 与 *星*"),
        ("`` a`b `` &amp; `&amp;`", "a`b & &amp;"),
        ("当 i<n 时\n\n> 引用", "当 i<n 时 引用"),
        ("~~~\n<b>\n```\n</b>\n~~~\n", "<b> ``` </b>"),
        ("```\n<script>\n", "<script>"),
        ("- ```\n  <b>\n\n  [r]: /a\n  ```\n后", "<b> [r]: /a 后"),
        ("<div>\n\n`<b>`", "<b>"),
        ("见[^1]\n\n[^1]: 脚注", "见1 脚注"),
        ("甲[^A][^b]\n\n[^a]: 一\n\n    续[x](/zzz)\n\n[^B]: 二\n\n后", "甲12 后 一 续x 二"),
        ("见[^无定义]", "见[^无定义]"),
        (
            "文\n\n    List<String> a = x;\n    <div>hi</div>\n\n后",
            "文 List<String> a = x; <div>hi</div> 后",
        ),
        ("    <!-- x -->", "<!-- x -->"),
        ("- 项\n\n      <b>", "项 <b>"),
        (
            "1. 步骤\n\t```java\n\tList<String> a;\n\n\tint b;\n\t```\n",
            "步骤 List<String> a; int b;",
        ),
        (
            "- 步骤\n    - 子项\n\n"
            "        ```java\n        List<String> a;\n\n        int b;\n        ```\n",
            "步骤 子项 List<String> a; int b;",
        ),
        ("1.\t```html\n\t<b>x</b>\n\t```", "<b>x</b>"),
        ("1. a\n   ```\n   code\n```\n\n<!-- y -->", "a code <!-- y -->"),
        ("\ufeff```\n<b>\n```", "<b>"),
        ("a <!-- 半截\n\n后文", "a <!-- 半截 后文"),
        ("<div>\na <!-- x\n\n后文", "a 后文"),
        # not a tag in Markdown, so the page shows it
        ('<a href="/a"title="t">x', '<a href="/a"title="t">x'),
        # `~` and `~~` do not pair with each other
        ("~甲 ~~乙~", "甲 ~~乙"),
        # an unfinished script ends with the paragraph around it
        ("用 <script> 标签\n\n后文", "用 后文"),
        ("5 * 3 与 **粗**", "5 * 3 与 粗"),
        (
            "用 <!-- 开头表示注释 A\n\n后文 B\n\n<!-- c -->\n\n尾",
            "用 <!-- 开头表示注释 A 后文 B 尾",
        ),
        ("用 <!-- 开头 A\n\n后文 `-->` B", "用 <!-- 开头 A 后文 --> B"),
        ("见 `a\n<b>` 与 `c\n2. <d>`", "见 a <b> 与 c 2. <d>"),
        ("-     <b>", "<b>"),
        # a table of one column needs no "|" in its heading
        ("甲\n-|\n乙|丙\n<b>\n`<!-- y -->`", "甲 乙 ``"),
        ("甲\n---\n乙", "甲 乙"),
        ("# 甲\n-|\n乙", "甲 -| 乙"),
        # an empty item does not end a paragraph or indented code
        ("    甲\n\n1.     \n        乙 <!-- y -->", "甲 1. 乙"),
        ("甲\n> -     \n>        <b>乙</b>", "甲 - 乙"),
        ("    甲\n\n[^a]: -     \n          **乙**\n\n[^a]", "甲 1 - 乙"),
        ("甲\n\n-\n  乙", "甲 乙"),
        # a tag alone that leaves a quote or list is a block of one line, unlike <div>
        ("1. 甲\n<br>\n`乙` ![丙](/zzz.png)", "甲 乙 丙"),
        ("> 甲\n<br>\n# 乙", "甲 乙"),
        ("- 甲\n<div>\n`<!-- y -->`", "甲 ``"),
        ("> [r]: /a\n    乙 ![丙](/zzz.png)", "乙 丙"),
        # right below a reference only some blocks can start
        ("[r]: /a\n<br>\n![甲](/zzz.png)", "甲"),
        ("[r]: /a\n- -     <b>", "<b>"),
        ("> -\t\t<b>\n后", "<b> 后"),
    ],
)
def test_按读者看到的文字匹配__去掉记号后的文字(body: str, text: str) -> None:
    assert plain_text(body) == text


_HOSTILE = [
    "<a " * 100_000,
    "```\n" + "<a " * 100_000,
    "<!--" * 100_000,
    "<script " * 100_000,
    "<script></script " * 30_000,
    "`a``" * 50_000,
    "](" * 100_000,
    "](x (" * 50_000,
    '](x "' * 50_000,
    "[[]" * 100_000,
    "<!" * 100_000,
    "[a]: " * 100_000,
    "> " * 100_000,
    "- " * 100_000,
    "- " * 50_000 + "\n" * 50_000,
    "> " * 50_000 + "\n" + "> a\n" * 20_000,
    "a <!--" * 50_000,
    "[^a]: x\n" * 20_000,
    "[^" * 100_000,
    "- a\n\n      b\n" * 10_000,
    "```\n```\n" * 20_000,
    "* " * 100_000 + "x",
    "|-" + " " * 100_000 + "x",
    "a\n-|" + " " * 100_000 + "x",
    "|-" * 100_000 + "x",
    "-" * 100_000 + "x",
    "- - " + " " * 100_000 + "x",
    "<b>" + " " * 100_000 + "x",
    "1." + " " * 100_000 + "x",
    "\t" * 100_000 + "x",
    "`\n" * 50_000,
    "[^a]" * 50_000 + "\n\n[^a]: x",
    "".join(f"[^{n}]: x\n" for n in range(20_000)),
    "*" * 200_000,
    "<div>\n" * 30_000 + "`x`" * 30_000,
    "\n" * 100_000,
    " " * 100_000,
    "<a" + " " * 100_000,
    "<a " + "href=" * 60_000,
    "<a " + "src= " * 60_000,
    "a<b " + "src=x " * 50_000,
    "a <!--" * 50_000 + "\n\n-->",
]


@pytest.mark.usefixtures("old_objects_left_out")
@pytest.mark.parametrize("body", _HOSTILE, ids=lambda body: repr(body[:10]))
def test_按读者看到的文字匹配__刁钻输入不拖慢(body: str) -> None:
    before = _ruler()
    started = time.thread_time()
    plain_text(body)
    spent = time.thread_time() - started
    ruler = (before + _ruler()) / 2
    # for 100 KB; the bodies here are up to 700 KB
    assert spent < _PARSE_RULERS * ruler * max(1, len(body) / 100_000)


@pytest.mark.usefixtures("old_objects_left_out")
@pytest.mark.parametrize("body", _HOSTILE, ids=lambda body: repr(body[:10]))
def test_按读者看到的文字匹配__任何输入都能中途停下(body: str) -> None:
    before = _ruler()
    budget = CpuBudget(0.1)
    with contextlib.suppress(OverBudgetError):  # some are done by then
        features("", "", _plain_text(body, budget), budget)
    used = budget.used()
    ruler = (before + _ruler()) / 2
    assert used < 0.1 + _STOP_RULERS * ruler


def test_按读者看到的文字匹配__算相关文章的特征也能中途停下() -> None:
    with pytest.raises(OverBudgetError):
        features("", "", "缓存" * 500_000, CpuBudget(0.01))

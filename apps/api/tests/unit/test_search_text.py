import time

import pytest

from app.content.search.text import (
    Segment,
    mark,
    matches,
    plain_text,
    snippet,
    term_patterns,
)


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
        '<a href="/a"title="zzz">x</a>',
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
        "> <div>`<!-- zzz -->`</div>",
        "- <div>`<!-- zzz -->`</div>",
    ],
)
def test_按读者看到的文字匹配__地址与注释的各种写法搜不到(body: str) -> None:
    assert "zzz" not in plain_text(body).lower()


@pytest.mark.parametrize(
    ("body", "text"),
    [
        ("# 标题\n\n> - **粗**与_斜_和~~删~~", "标题 粗与斜和删"),
        ("1. 见[官方文档](/a)后", "见官方文档后"),
        ("[官方文档][r]与[`List`](/a)", "官方文档与List"),
        ("| a | b |\n| --- | :-: |\n| c | d |", "a b c d"),
        ("snake_case 与 `a*b_` 与 \\*星\\*", "snake_case 与 a*b_ 与 *星*"),
        ("`` a`b `` &amp; `&amp;`", "a`b & &amp;"),
        ("当 i<n 时\n\n> 引用", "当 i<n 时 引用"),
        ("~~~\n<b>\n```\n</b>\n~~~\n", "<b> ``` </b>"),
        ("```\n<script>\n", "<script>"),
        ("- ```\n  <b>\n\n  [r]: /a\n  ```\n后", "<b> [r]: /a 后"),
        ("<div>\n\n`<b>`", "<b>"),
        ("见[^1]\n\n[^1]: 脚注", "见[^1] [^1]: 脚注"),
    ],
)
def test_按读者看到的文字匹配__去掉记号后的文字(body: str, text: str) -> None:
    assert plain_text(body) == text


@pytest.mark.parametrize(
    "body",
    [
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
        "<div>\n" * 30_000 + "`x`" * 30_000,
        "\n" * 100_000,
        " " * 100_000,
        "<a" + " " * 100_000,
    ],
    ids=lambda body: repr(body[:10]),
)
def test_按读者看到的文字匹配__刁钻输入不拖慢(body: str) -> None:
    started = time.perf_counter()
    plain_text(body)
    assert time.perf_counter() - started < 1

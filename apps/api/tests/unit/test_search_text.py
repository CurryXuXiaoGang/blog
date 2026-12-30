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
        "<div>\na <!-- zzz\n\nzzz",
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
        ("见[^1]\n\n[^1]: 脚注", "见 脚注"),
        ("甲[^A][^b]\n\n[^a]: 一\n\n    续[x](/zzz)\n\n[^B]: 二\n\n后", "甲 后 一 续x 二"),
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
        ("5 * 3 与 **粗**", "5 * 3 与 粗"),
        ("见 `a\n<b>` 与 `c\n2. <d>`", "见 a <b> 与 c 2. <d>"),
        ("-     <b>", "<b>"),
        ("> -\t\t<b>\n后", "<b> 后"),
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
    ],
    ids=lambda body: repr(body[:10]),
)
def test_按读者看到的文字匹配__刁钻输入不拖慢(body: str) -> None:
    started = time.perf_counter()
    plain_text(body)
    assert time.perf_counter() - started < 1

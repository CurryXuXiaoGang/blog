import pytest

from app.content.search.text import Segment, mark, matches, snippet, term_patterns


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

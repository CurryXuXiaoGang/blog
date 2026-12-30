from __future__ import annotations

import uuid
from datetime import UTC, datetime, timedelta

from app.content.search.index import IndexedPost
from app.content.search.related import features, rank_related

_T = datetime(2026, 1, 1, tzinfo=UTC)


def _post(slug: str, text: str, *, day: int = 0, tags: frozenset[str] = frozenset()) -> IndexedPost:
    return IndexedPost(
        id=uuid.uuid4(),
        slug=slug,
        published_at=_T + timedelta(days=day),
        title=text,
        summary="",
        body="",
        features=features(text, "", ""),
        tags=tags,
    )


def _slugs(posts: list[IndexedPost]) -> list[str]:
    return [post.slug for post in posts]


def test_相关文章__特征是相邻两字与两个字符以上的英文和数字() -> None:
    assert features("", "", "数据库 React a 16 用 v2") == {
        "数据": 1,
        "据库": 1,
        "react": 1,
        "16": 1,
        "v2": 1,
    }


def test_相关文章__标题计3摘要计2正文计1() -> None:
    assert features("缓存", "缓存 redis", "缓存 redis REDIS") == {"缓存": 6, "redis": 4}


def test_相关文章__只留最重的200个特征() -> None:
    kept = features("重要", "", " ".join(f"w{n}" for n in range(500)))

    assert len(kept) == 200
    assert kept["重要"] == 3


def test_相关文章__相似的排在前面且不含自身() -> None:
    current = _post("jia", "数据库索引")
    others = [_post("bing", "数据清洗", day=9), _post("yi", "数据库索引进阶"), current]

    assert _slugs(rank_related(current, others)) == ["yi", "bing"]


def test_相关文章__没有共同内容() -> None:
    assert rank_related(_post("a", "数据库"), [_post("b", "红烧肉"), _post("c", "骑车")]) == []


def test_相关文章__只有标签相同而没有共同内容的不列() -> None:
    tags = frozenset({"随笔"})
    current = _post("a", "数据库", tags=tags)

    assert rank_related(current, [_post("b", "红烧肉", tags=tags), _post("c", "骑车")]) == []


def test_相关文章的更新与缺省__少于3篇时为空() -> None:
    current = _post("a", "数据库")

    assert rank_related(current, []) == []
    assert rank_related(current, [_post("b", "数据库")]) == []


def test_相关文章__三篇同题材时仍列出() -> None:
    current = _post("a", "数据库")

    ranked = rank_related(current, [_post("b", "数据库"), _post("c", "数据库", day=1)])

    assert _slugs(ranked) == ["c", "b"]


def test_相关文章__最多3篇且同分新的在前() -> None:
    current = _post("a", "数据库索引")
    # equally similar, each half of them through other words
    texts = ("数据库", "库索引", "数据库", "库索引")
    others = [_post(f"p{n}", text, day=n) for n, text in enumerate(texts)]

    assert _slugs(rank_related(current, others)) == ["p3", "p2", "p1"]
    assert _slugs(rank_related(current, others, limit=2)) == ["p3", "p2"]


def test_相关文章__相似度相同时标签相同的排前() -> None:
    tags = frozenset({"数据库"})
    current = _post("a", "数据库索引", tags=tags)
    plain, tagged = _post("new", "数据库", day=5), _post("old", "数据库", tags=tags)

    assert _slugs(rank_related(current, [plain, tagged])) == ["old", "new"]

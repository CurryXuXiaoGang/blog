from __future__ import annotations

import uuid
from dataclasses import replace
from datetime import UTC, datetime, timedelta
from pathlib import Path

from app.content.search.budget import CpuBudget
from app.content.search.index import IndexedPost
from app.content.search.plain import plain_text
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


def _written(
    title: str, summary: str, body: str, tags: frozenset[str] = frozenset()
) -> IndexedPost:
    text = plain_text(body, CpuBudget(60))
    return IndexedPost(
        id=uuid.uuid4(),
        slug=title,
        published_at=_T,
        title=title,
        summary=summary,
        body=text,
        features=features(title, summary, text),
        tags=tags,
    )


# the posts of the screenshots; every summary says 示例文章
_EXPIRY = _written(
    "示例：缓存失效的三种做法",
    "示例文章：到期、主动清除和版本号，各适合什么场合。",
    "缓存能让页面更快，难的是内容变了以后怎么让旧的失效。\n\n"
    "## 到期\n\n给每份缓存一个期限，过了就重新取。简单，但期限内可能看到旧内容。\n\n"
    "## 主动清除\n\n内容一改就清掉对应的缓存。及时，但要知道该清哪些。\n\n"
    "## 版本号\n\n把版本写进键里，内容变了键也变，用 `React` 开发时静态文件常这样做。",
)
_REACT = _written(
    "示例：用 React 开发时怎样放缓存",
    "示例文章：服务端组件里的读取，哪些该缓存。",
    "页面在服务端渲染时，同一次请求里的读取可以共用一份缓存。\n\n"
    "要给读者看最新内容的地方，就不要缓存。",
)
_INDEX = _written(
    "示例：数据库索引入门",
    "示例文章：索引为什么能让查询变快。",
    "索引像书后面的目录。查询先看索引，再去取那一行。\n\n"
    "常用的查询结果也可以放进缓存，但要处理失效。",
)
_RICE = _written(
    "示例：一碗蛋炒饭", "示例文章：隔夜饭更好炒。", "先炒蛋，盛出来，再炒饭，最后放一起。"
)
# other subjects of daily life
_RIDE = _written(
    "环湖骑车",
    "示例文章：周末绕湖一圈。",
    "早上出门风小，沿着湖边骑，中午在渡口吃面，下午原路回来。",
)
_CAT = _written(
    "家里来了一只猫",
    "示例文章：头三天怎么过。",
    "先让它待在一个房间，放好水和猫砂，等它自己出来。",
)
_MINT = _written(
    "阳台上的薄荷",
    "示例文章：浇水和剪枝。",
    "土干了再浇透，长高了就剪，剪下来的插在水里还能活。",
)


def test_相关文章__只有示例文章几个字相同的不列() -> None:
    posts = [_EXPIRY, _REACT, _INDEX, _RICE]

    # about 0.056 and 0.024; the fried rice has 0.005
    assert rank_related(_EXPIRY, posts) == [_REACT, _INDEX]
    assert rank_related(_REACT, posts) == [_EXPIRY]
    assert rank_related(_RICE, posts) == []


def test_相关文章__话题各不相同的短文互不列出() -> None:
    posts = [_RICE, _RIDE, _CAT, _MINT]

    for post in posts:
        assert rank_related(post, posts) == [], post.title


def test_相关文章__项目文档与生活短文互不列出() -> None:
    root = Path(__file__).resolve().parents[4]
    documents = [
        _written(path.stem, "", path.read_text(encoding="utf-8"))
        for path in sorted((root / "docs/baseline").glob("*.md"))
    ]
    life = [_RICE, _RIDE, _CAT, _MINT]
    assert len(documents) >= 3

    for post in life:
        assert not set(_slugs(rank_related(post, documents + life))) & set(_slugs(documents))
    for document in documents:
        related = _slugs(rank_related(document, documents + life))
        assert related  # others of the same project
        assert not set(related) & set(_slugs(life))


def test_相关文章__标签相同也不能让不够相似的列出() -> None:
    tags = frozenset({"示例"})
    current, rice = replace(_EXPIRY, tags=tags), replace(_RICE, tags=tags)

    assert rank_related(current, [_REACT, _INDEX, rice]) == [_REACT, _INDEX]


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

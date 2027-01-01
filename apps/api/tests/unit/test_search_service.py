from __future__ import annotations

import uuid
from collections import Counter
from datetime import UTC, datetime

from app.content.search.index import IndexedPost
from app.content.search.service import _search


def _post(slug: str, title: str, summary: str, body: str) -> IndexedPost:
    return IndexedPost(
        id=uuid.uuid4(),
        slug=slug,
        published_at=datetime(2026, 1, 1, tzinfo=UTC),
        title=title,
        summary=summary,
        body=body,
        features=Counter(),
    )


def test_结果的排序与显示__重复的词只计一次() -> None:
    posts = [
        _post("a", "React", "", "缓存"),  # 10 + 1; 21 if React counted twice
        _post("b", "缓存", "React", ""),  # 10 + 4; 18 if React counted twice
    ]

    for query in ("缓存 React", "缓存 React react", "REACT 缓存 React 缓存 react"):
        found = _search(posts, query, page=1, page_size=10, with_authors=False)

        assert [hit.slug for hit in found.items] == ["b", "a"], query

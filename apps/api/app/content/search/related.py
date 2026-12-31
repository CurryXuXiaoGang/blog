from __future__ import annotations

import math
import re
from collections import Counter
from typing import TYPE_CHECKING

from app.content.search.budget import CpuBudget

if TYPE_CHECKING:
    from app.content.search.index import IndexedPost  # it imports this module

# two neighbouring Chinese characters, overlapping, or a word or number of two or more
_FEATURE = re.compile(r"(?=([\u4e00-\u9fff]{2}))|([a-z0-9]{2,})")
_KEPT_FEATURES = 200
_CHECKED_EVERY = 1000
_MIN_PUBLISHED = 3
_TAG_WEIGHT = 0.2
# Posts less alike than this share only everyday words. Measured with `features` and `_cosine`:
# short posts on different subjects 0.010-0.012, two on the same one 0.103; the sample posts
# 0.005-0.006 when unrelated, 0.024 and 0.056 when related; 32 project documents against 4 posts
# of daily life at most 0.016, while 444 of the 496 pairs of those documents stay (design D12).
_LEAST_SIMILARITY = 0.02


def features(title: str, summary: str, body: str, budget: CpuBudget | None = None) -> Counter[str]:
    """What a post is about: its heaviest words and pairs of characters (design D12).

    Raises OverBudgetError when it takes longer than `budget`, if there is one.
    """
    counts: Counter[str] = Counter()
    for text, weight in ((title, 3), (summary, 2), (body, 1)):
        for number, found in enumerate(_FEATURE.finditer(text.lower())):
            if budget and number % _CHECKED_EVERY == 0:
                budget.check()
            counts[found[1] or found[2]] += weight
    return Counter(dict(counts.most_common(_KEPT_FEATURES)))


def rank_related(
    current: IndexedPost, others: list[IndexedPost], limit: int = 3
) -> list[IndexedPost]:
    """The posts most like `current`; shared tags reorder them but never add one."""
    others = [post for post in others if post.id != current.id]
    published = len(others) + 1
    if published < _MIN_PUBLISHED:
        return []
    frequency = Counter(feature for post in (current, *others) for feature in post.features)
    # N + 1 keeps a word that every post has above zero, which matters while there are few posts
    idf = {feature: math.log((published + 1) / df) for feature, df in frequency.items()}
    scored: list[tuple[float, IndexedPost]] = []
    for post in others:
        similarity = _cosine(current.features, post.features, idf)
        if similarity >= _LEAST_SIMILARITY:
            scored.append((similarity + _TAG_WEIGHT * _jaccard(current.tags, post.tags), post))
    scored.sort(key=lambda entry: (entry[0], entry[1].published_at), reverse=True)
    return [post for _, post in scored[:limit]]


def _cosine(a: Counter[str], b: Counter[str], idf: dict[str, float]) -> float:
    # fsum does not depend on the order, so equally similar posts tie exactly
    dot = math.fsum(a[feature] * b[feature] * idf[feature] ** 2 for feature in a.keys() & b.keys())
    return dot / (_length(a, idf) * _length(b, idf)) if dot else 0.0


def _length(counts: Counter[str], idf: dict[str, float]) -> float:
    return math.sqrt(math.fsum((count * idf[feature]) ** 2 for feature, count in counts.items()))


def _jaccard(a: frozenset[str], b: frozenset[str]) -> float:
    return len(a & b) / len(a | b) if a and b else 0.0

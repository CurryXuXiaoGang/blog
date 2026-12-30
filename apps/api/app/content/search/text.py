import re
from typing import NamedTuple

_HAN = r"\u4e00-\u9fff"
_BOUNDARY = re.compile(rf"(?<=[{_HAN}])(?=[A-Za-z0-9])|(?<=[A-Za-z0-9])(?=[{_HAN}])")

# Leaves room for an ellipsis at each end within the 100 characters the spec allows.
_SNIPPET_LENGTH = 96
_SNIPPET_LEAD = 30


class Segment(NamedTuple):
    text: str
    hit: bool


def term_patterns(query: str) -> list[re.Pattern[str]]:
    # Writers often space Chinese off from letters and digits; readers often do not.
    return [
        re.compile(r"\s*".join(map(re.escape, _BOUNDARY.split(term))), re.IGNORECASE)
        for term in query.split()
    ]


def matches(patterns: list[re.Pattern[str]], *fields: str) -> bool:
    return all(any(pattern.search(field) for field in fields) for pattern in patterns)


def mark(patterns: list[re.Pattern[str]], text: str) -> list[Segment]:
    return _segments(text, _spans(patterns, text), 0, len(text))


def snippet(patterns: list[re.Pattern[str]], body: str, summary: str) -> list[Segment]:
    text = body
    spans = _spans(patterns, body)
    start = max(0, spans[0][0] - _SNIPPET_LEAD) if spans else 0
    if not spans:
        text = summary
        spans = _spans(patterns, summary)
    end = min(len(text), start + _SNIPPET_LENGTH)
    segments = _segments(text, spans, start, end)
    if start > 0:
        segments.insert(0, Segment("…", False))
    if end < len(text):
        segments.append(Segment("…", False))
    return segments


def _spans(patterns: list[re.Pattern[str]], text: str) -> list[tuple[int, int]]:
    spans: list[tuple[int, int]] = []
    for start, end in sorted(m.span() for p in patterns for m in p.finditer(text)):
        if spans and start <= spans[-1][1]:
            spans[-1] = (spans[-1][0], max(spans[-1][1], end))
        else:
            spans.append((start, end))
    return spans


def _segments(text: str, spans: list[tuple[int, int]], start: int, end: int) -> list[Segment]:
    """Cut after matching, so a hit that straddles the edge of the window stays marked."""
    segments: list[Segment] = []
    done = start
    for hit_start, hit_end in spans:
        low, high = max(hit_start, start), min(hit_end, end)
        if low >= high:
            continue
        segments.append(Segment(text[done:low], False))
        segments.append(Segment(text[low:high], True))
        done = high
    segments.append(Segment(text[done:end], False))
    return [segment for segment in segments if segment.text]

import html
import re
from bisect import bisect_left, bisect_right
from typing import NamedTuple

_HAN = r"\u4e00-\u9fff"
_BOUNDARY = re.compile(rf"(?<=[{_HAN}])(?=[A-Za-z0-9])|(?<=[A-Za-z0-9])(?=[{_HAN}])")

# Leaves room for an ellipsis at each end within the 100 characters the spec allows.
_SNIPPET_LENGTH = 96
_SNIPPET_LEAD = 30

# real HTML only, so that the "<" of "i<n" cannot reach a ">" further down the text:
# a tag name with well-formed ASCII attributes, a comment, or a <scheme:...> autolink
_ATTRIBUTE = r"""\s+[A-Za-z_:][A-Za-z0-9_.:-]*(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'=<>`]+))?"""
TAG = re.compile(
    rf"<[A-Za-z][A-Za-z0-9-]*(?:{_ATTRIBUTE})*\s*/?>"
    r"|</[A-Za-z][A-Za-z0-9-]*\s*>"
    r"|<!--(?s:.*?)-->"
    r"|<[A-Za-z][A-Za-z0-9+.-]+:[^\s<>]*>"
)
# ASCII only, so that Chinese text written right after an address still counts
URL = re.compile(r"https?://[A-Za-z0-9\-._~:/?#\[\]@!$&'()*+,;=%]+")

# One left-to-right scan: whichever of code, comment, tag or address starts first wins, so a
# backtick inside a comment opens no code and a "<!--" inside code hides nothing.
# The repeats are bounded or stop at "<" to stay linear on hostile input.
_CONSTRUCT = re.compile(
    "|".join(
        (
            r"^(?P<quote>(?:[ ]{0,3}>)*)"
            r"(?P<lead>[ ]{0,3}(?:(?:[-*+]|\d{1,9}[.)])[ \t]{1,4})?[ ]{0,3})"
            r"(?P<fence>`{3,}(?=[^`\n]*$)|~{3,})",
            # a reference definition
            r"^[ \t>]*(?:(?:[-*+]|\d{1,9}[.)])[ \t]+)?\[(?!\^)(?:\\.|[^\[\]\\]){1,999}\]:"
            r"[ \t]*(?:\n[ \t>]*)?(?:<[^<>\n]*>|\S+)"
            r"""(?:(?:[ \t]+|[ \t]*\n[ \t>]*)(?:"[^"]{0,999}"|'[^']{0,999}'|\([^()]{0,999}\)))?"""
            r"[ \t]*$",
            r"\\(?P<escaped>[!-/:-@\[-`{-~])",
            r"(?P<ticks>`+)",
            # a browser hides everything after an unclosed comment or script, so so do we
            r"<!--(?s:.*?)(?:-->|\Z)",
            r"(?i:<(?P<raw>script|style)(?![A-Za-z0-9-])(?s:.*?)(?:</(?P=raw)(?![A-Za-z0-9-])"
            r"[^<>]*>|\Z))",
            r"<[^\s<>@]+@[^\s<>]+>",
            TAG.pattern,
            r"<[!?][^<>]*>",
            r"</[A-Za-z][^<>]*>",
            # malformed tags that a browser still accepts, and so never shows
            r"<[A-Za-z][^<>\s]*\s[^<>]*(?i:href|src)\s*=[^<>]*>",
            r"(?P<target>\]\()",
            r"(?P<label>\]\[[^\[\]]*\])",
            rf"(?i:{URL.pattern}|www\.[A-Za-z0-9\-._~:/?#@!$&'()*+,;=%]+)",
        )
    ),
    re.MULTILINE,
)
# where a paragraph ends, which no inline code can cross
_BREAK = re.compile(r"\n(?=[ \t]*(?:$|[#>|<]|[-*+][ \t]|\d{1,9}[.)][ \t]|```|~~~))", re.MULTILINE)
# raw HTML up to the next blank line: a backtick in it is not code, so it must not shield a comment
_HTML_BLOCK = re.compile(
    r"^(?:[ ]{0,3}(?:>|[-*+][ ]|\d{1,9}[.)][ ]))*[ ]{0,3}"
    r"</?(?:address|article|aside|blockquote|caption|center|dd|details|dialog|div|dl|dt"
    r"|fieldset|figcaption|figure|footer|form|h[1-6]|header|hr|li|main|menu|nav|ol|p|pre|section"
    r"|summary|table|tbody|td|tfoot|th|thead|tr|ul)(?![A-Za-z0-9-])",
    re.MULTILINE | re.IGNORECASE,
)
_BLANK_LINE = re.compile(r"^[ \t]*$", re.MULTILINE)
_SPACE = re.compile(r"\s*")
_ANGLE_ADDRESS = re.compile(r"<[^<>\n]*>")
_PARENTHESIS = re.compile(r"[()]|\s+")
_TITLE = re.compile(r""""(?:\\.|[^"\\]){0,999}"|'(?:\\.|[^'\\]){0,999}'|\([^()]{0,999}\)""")
_BLOCK_MARK = re.compile(
    r"^[ \t]*(?:(?:>|(?:#{1,6}|[-*+]|\d{1,9}[.)])(?=\s))[ \t]*)+", re.MULTILINE
)
# rules, setext underlines and table delimiter rows
_RULE = re.compile(r"^[ \t|:=*_-]+$", re.MULTILINE)
# underscores inside a word, as in snake_case, are not emphasis
_EMPHASIS = re.compile(r"\*+|~~|(?<![A-Za-z0-9])_+|_+(?![A-Za-z0-9])|(?<!\S)\||\|(?!\S)")
_BRACKET = re.compile(r"!?\[|\]\x01?")
_KEPT = re.compile(r"\x00(\d+)\x00")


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


def plain_text(markdown: str) -> str:
    """What a reader sees: code verbatim, everything else without markup and addresses."""
    # NUL and SOH mark places below, so the body must not bring its own
    source = markdown.replace("\r\n", "\n").replace("\x00", "").replace("\x01", "")
    kept: list[str] = []  # code and escaped characters, which markup removal must not touch
    pieces: list[str] = []

    def keep(text: str) -> None:
        pieces.append(f"\x00{len(kept)}\x00")
        kept.append(text)

    runs: dict[int, list[int]] = {}
    for run in re.finditer("`+", source):
        runs.setdefault(len(run[0]), []).append(run.start())
    breaks = [m.start() for m in _BREAK.finditer(source)]
    closers = _closing_parentheses(source)
    html_starts = [m.start() for m in _HTML_BLOCK.finditer(source)]
    blanks = [m.start() for m in _BLANK_LINE.finditer(source)]

    def in_html_block(at: int) -> bool:
        block = bisect_right(html_starts, at)
        blank = bisect_right(blanks, at)
        return block > 0 and (blank == 0 or html_starts[block - 1] > blanks[blank - 1])

    done = 0
    while found := _CONSTRUCT.search(source, done):
        pieces.append(source[done : found.start()])
        done = found.end()
        if (found["fence"] or found["ticks"]) and in_html_block(found.start()):
            pieces.append(" ")
        elif found["fence"]:
            code, done = _fenced_code(source, found)
            pieces.append(" ")
            keep(code)
            pieces.append(" ")
        elif found["escaped"]:
            keep(found["escaped"])
        elif ticks := found["ticks"]:
            same = runs.get(len(ticks), [])
            index = bisect_left(same, done)
            close = same[index] if index < len(same) else None
            next_break = bisect_left(breaks, done)
            if close is None or (next_break < len(breaks) and breaks[next_break] < close):
                keep(ticks)
            else:
                keep(source[done:close])
                done = close + len(ticks)
        elif found["target"]:
            end = _target_end(source, done, closers)
            pieces.append("]\x01" if end else "](")
            done = end or done
        elif found["label"]:
            pieces.append("]\x01")
        else:
            pieces.append(" ")
    pieces.append(source[done:])

    text = "".join(pieces)
    for noise, rest in ((_RULE, " "), (_BLOCK_MARK, ""), (_EMPHASIS, "")):
        text = noise.sub(rest, text)
    text = html.unescape(_without_link_brackets(text))
    text = _KEPT.sub(lambda m: kept[int(m[1])], text)
    return " ".join(text.split())


def _fenced_code(source: str, opening: re.Match[str]) -> tuple[str, int]:
    """The code of the block that `opening` starts, and where the block ends."""
    quote = re.compile(rf"(?:[ ]{{0,3}}>){{{opening['quote'].count('>')}}}")
    indent = len(opening["lead"])
    fence = opening["fence"]
    closing = re.compile(rf"[ ]{{0,3}}{fence[0]}{{{len(fence)},}}[ \t]*$")
    lines: list[str] = []
    end = source.find("\n", opening.end()) + 1 or len(source)
    while end < len(source):
        stop = source.find("\n", end) + 1 or len(source)
        line = source[end:stop].rstrip("\n")
        prefix = quote.match(line)
        rest = line[prefix.end() :] if prefix else ""
        # leaving the quote or list item ends the block even without a closing fence
        if not prefix or (rest.strip() and rest[:indent].strip()):
            break
        end = stop
        if closing.match(rest[indent:]):
            break
        lines.append(rest[indent:])
    return "\n".join(lines), end


def _closing_parentheses(source: str) -> dict[int, int]:
    """Where each "(" closes, found in one pass; whitespace ends any address."""
    closers: dict[int, int] = {}
    opened: list[int] = []
    for found in _PARENTHESIS.finditer(source):
        if found[0] == "(":
            opened.append(found.start())
        elif found[0] != ")":
            opened.clear()
        elif opened:
            closers[opened.pop()] = found.start()
    return closers


def _target_end(source: str, start: int, closers: dict[int, int]) -> int | None:
    """The end of the "address title)" of a link or image that begins at `start`."""
    at = _skip_space(source, start)
    if angle := _ANGLE_ADDRESS.match(source, at):
        at = angle.end()
    else:
        while at < len(source) and source[at] != ")" and not source[at].isspace():
            # a nested pair is jumped over, so hostile runs of "(" are not rescanned
            if source[at] == "(":
                if at not in closers:
                    return None
                at = closers[at]
            at += 2 if source[at] == "\\" else 1
    at = _skip_space(source, at)
    if title := _TITLE.match(source, at):
        at = _skip_space(source, title.end())
    return at + 1 if source.startswith(")", at) else None


def _skip_space(source: str, at: int) -> int:
    space = _SPACE.match(source, at)
    return space.end() if space else at


def _without_link_brackets(text: str) -> str:
    """Drop the pair around link text and image descriptions; other brackets are visible."""
    opened: list[re.Match[str]] = []
    dropped: list[tuple[int, int]] = []
    for found in _BRACKET.finditer(text):
        if found[0].endswith("["):
            opened.append(found)
        elif opened:
            opening = opened.pop()
            if found[0] != "]":
                dropped += [opening.span(), found.span()]
    pieces: list[str] = []
    done = 0
    for start, end in sorted(dropped):
        pieces.append(text[done:start])
        done = end
    pieces.append(text[done:])
    return "".join(pieces).replace("\x01", "")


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

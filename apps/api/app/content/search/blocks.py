"""The block structure of a Markdown body, as far as hiding and keeping text depends on it.

Which lines are code, raw HTML or footnotes follows from the quotes and list items around them,
which no single regex can tell. Every step looks at one line and at most _MAX_DEPTH containers,
so hostile input stays linear.
"""

import re
from collections.abc import Callable
from typing import NamedTuple

# a tag name with well-formed ASCII attributes
_ATTRIBUTE = r"""\s+[A-Za-z_:][A-Za-z0-9_.:-]*(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'=<>`]+))?"""
OPEN_TAG = rf"<[A-Za-z][A-Za-z0-9-]*(?:{_ATTRIBUTE})*\s*/?>"
CLOSE_TAG = r"</[A-Za-z][A-Za-z0-9-]*\s*>"


class Line(NamedTuple):
    text: str
    raw: bool  # in a raw HTML block, where a backtick or backslash is an ordinary character


_QUOTE = re.compile(r"[ ]{0,3}>[ ]?")
# the match is as wide as the indent that keeps a later line inside the item
_ITEM = re.compile(r"[ ]{0,3}(?:[-*+]|(\d{1,9})[.)])(?:[ ]{1,4}(?![ ])|[ ](?=[ ]{4})|$)")
_FOOTNOTE = re.compile(r"[ ]{0,3}\[\^([^\[\]\s]{1,999})\]:[ ]*")
_RULE = re.compile(r"[ ]{0,3}([-*_])(?:[ ]*\1){2,}[ ]*$")
_HEADING = re.compile(r"[ ]{0,3}#{1,6}(?:[ ]|$)")
_FENCE = re.compile(r"[ ]{0,3}(`{3,}(?=[^`]*$)|~{3,})")
# raw HTML that runs to its end mark, blank lines and all
_HTML_UNTIL = (
    (re.compile(r"[ ]{0,3}<!--"), re.compile("-->")),
    (
        re.compile(r"[ ]{0,3}<(?:script|style|pre|textarea)(?![A-Za-z0-9-])", re.IGNORECASE),
        re.compile(r"</(?:script|style|pre|textarea)>", re.IGNORECASE),
    ),
)
# raw HTML that runs to the next blank line
_HTML_BLOCK = re.compile(
    r"[ ]{0,3}</?(?:address|article|aside|blockquote|caption|center|dd|details|dialog|div|dl|dt"
    r"|fieldset|figcaption|figure|footer|form|h[1-6]|header|hr|li|main|menu|nav|ol|p|section"
    r"|summary|table|tbody|td|tfoot|th|thead|tr|ul)(?![A-Za-z0-9-])",
    re.IGNORECASE,
)
_HTML_LINE = re.compile(rf"[ ]{{0,3}}(?:{OPEN_TAG}|{CLOSE_TAG})[ ]*$")

_TABLE_ROW = re.compile(r"[ ]{0,3}(?=.*\|)\|?[ ]*:?-+:?[ ]*(?:\|[ ]*:?-+:?[ ]*)*(?:\|[ ]*)?$")
_QUOTES = re.compile(r"(?:[ ]{0,3}>)*")
_UNDERLINE = re.compile(r"(?:=+|-+)[ ]*$")
# only a bullet or a "1." with something after it can break into a paragraph
_BREAKING_ITEM = re.compile(r"(?:[-*+]|1[.)])[ ]+\S")
_ORDERED_ITEM = re.compile(r"\d{1,9}[.)][ ]+\S")

_IN_QUOTE = 0  # any other container is the indent its lines need
_FOOTNOTE_INDENT = 4
_CODE_INDENT = 4
_MAX_DEPTH = 32


def split_blocks(
    markdown: str, keep: Callable[[str], str]
) -> tuple[list[Line], dict[str, list[Line]]]:
    """The body's lines, and apart from them each footnote's by its casefolded label.

    Code blocks become whatever `keep` returns for their content.
    """
    lines = [line.expandtabs(4) for line in markdown.split("\n")]
    body: list[Line] = []
    notes: dict[str, list[Line]] = {}
    stack: list[int] = []
    open_notes: list[tuple[int, list[Line]]] = []  # where in the stack each footnote sits
    paragraph = False
    table = False
    after_blank = True
    at = 0

    def emit(*new: Line) -> None:
        (open_notes[-1][1] if open_notes else body).extend(new)

    def unreferring(text: str) -> str:
        # "[^a]" here is, or may be, plain text: it must not make a footnote count as referred to
        return text.replace("[^", keep("[^")) if "[^" in text else text

    def emit_raw(text: str) -> None:
        emit(Line(unreferring(text), True))

    def emit_code(code: list[str]) -> None:
        # the blank lines stop inline code from reaching across the block
        emit(Line("", False), Line(keep("\n".join(code)), False), Line("", False))

    while at < len(lines):
        line = lines[at]
        matched, pos = _continue(stack, line)
        opened: list[int] = []
        labels: list[tuple[int, str]] = []
        while matched + len(opened) < _MAX_DEPTH and not _RULE.match(line, pos):
            if found := _QUOTE.match(line, pos):
                opened.append(_IN_QUOTE)
            elif found := _FOOTNOTE.match(line, pos):
                labels.append((matched + len(opened), found[1].casefold()))
                opened.append(_FOOTNOTE_INDENT)
            elif found := _ITEM.match(line, pos):
                empty = not line[found.end() :].strip()
                # the same rule as _BREAKING_ITEM
                interrupting = paragraph and not opened and matched == len(stack)
                if interrupting and (empty or found[1] not in (None, "1")):
                    break
                opened.append(len(found[0].rstrip()) + 1 if empty else len(found[0]))
            else:
                break
            pos = found.end()
            paragraph = False

        blank = not line[pos:].strip()
        table = table and not (blank or opened or _starts_block(line, pos))
        fence = _FENCE.match(line, pos)
        lazy = (
            paragraph
            and not opened
            and matched < len(stack)
            and not (blank or fence or _starts_block(line, pos))
        )
        if not lazy:
            del stack[matched:]
            while open_notes and open_notes[-1][0] >= matched:
                open_notes.pop()
            for depth, label in labels:
                # the page shows only the first definition of a label
                first = label not in notes
                bucket: list[Line] = []
                if first:
                    notes[label] = bucket
                open_notes.append((depth, bucket))
                body.append(Line("", False))
            stack += opened

        prefixed = Line(line[pos:] if open_notes else line, False)
        if blank:
            emit(prefixed)
            paragraph, after_blank = False, True
            at += 1
        elif (after_blank or opened) and not paragraph and line.startswith(" " * _CODE_INDENT, pos):
            # this line may sit beside its list marker, so only later ones are checked again
            code = [line[pos + _CODE_INDENT :]]
            at += 1
            while at < len(lines):
                matched, pos = _continue(stack, lines[at])
                indented = lines[at].startswith(" " * _CODE_INDENT, pos)
                if matched < len(stack) or (lines[at][pos:].strip() and not indented):
                    break
                code.append(lines[at][pos + _CODE_INDENT :])
                at += 1
            emit_code(code)
            paragraph = False
        elif fence:
            mark = fence[1]
            indent = fence.start(1) - pos
            closing = re.compile(rf"[ ]{{0,3}}{mark[0]}{{{len(mark)},}}[ ]*$")
            code = []
            at += 1
            while at < len(lines):
                matched, pos = _continue(stack, lines[at])
                # leaving the quote or list item ends the block even without a closing fence
                if matched < len(stack):
                    break
                at += 1
                if closing.match(lines[at - 1], pos):
                    break
                rest = lines[at - 1][pos:]
                code.append(rest[min(indent, len(rest) - len(rest.lstrip(" "))) :])
            emit_code(code)
            paragraph, after_blank = False, False
        elif end := next((end for start, end in _HTML_UNTIL if start.match(line, pos)), None):
            emit_raw(prefixed.text)
            closed = end.search(line, pos)
            at += 1
            while not closed and at < len(lines):
                matched, pos = _continue(stack, lines[at])
                if matched < len(stack):
                    break
                emit_raw(lines[at][pos:] if open_notes else lines[at])
                closed = end.search(lines[at], pos)
                at += 1
            paragraph, after_blank = False, False
        # any tag alone on its line opens a block too, but cannot break into a paragraph;
        # one that has just left a quote or list item does, and stays inside it
        elif _HTML_BLOCK.match(line, pos) or (
            (not paragraph or lazy) and _HTML_LINE.match(line, pos)
        ):
            emit_raw(prefixed.text)
            at += 1
            while at < len(lines):
                matched, pos = _continue(stack, lines[at])
                if matched < len(stack) or not lines[at][pos:].strip():
                    break
                emit_raw(lines[at][pos:] if open_notes else lines[at])
                at += 1
            paragraph, after_blank = False, False
        else:
            # indented this far outside a paragraph is code to the renderer, not the start of one
            stray = not paragraph and line.startswith(" " * _CODE_INDENT, pos)
            emit(Line(unreferring(prefixed.text), False) if stray else prefixed)
            table = table or (paragraph and bool(_TABLE_ROW.match(line, pos)))
            paragraph = not (stray or table or _HEADING.match(line, pos) or _RULE.match(line, pos))
            after_blank = False
            at += 1
    return body, notes


def paragraph_breaks(lines: list[Line]) -> list[int]:
    """The numbers of the lines that inline code cannot reach into from the line before.

    Too many is as harmful as too few: backticks would pair differently from the page's.
    """
    breaks: list[int] = []
    depth = 0
    closed = True  # the line before cannot be carried on
    ordered = table = False
    for number, line in enumerate(lines):
        quotes = _QUOTES.match(line.text)
        end = quotes.end() if quotes else 0
        deeper = line.text[:end].count(">")
        body = line.text[end:].lstrip(" ")
        row = bool(_TABLE_ROW.match(line.text, end))
        if number and row and not table:
            breaks.append(number - 1)  # the header row stands apart from the text above
        table = bool(body) and (table or row)
        alone = bool(_HEADING.match(body) or _RULE.match(body) or _UNDERLINE.match(body))
        item = bool(_ORDERED_ITEM.match(body))
        if (
            closed
            or alone
            or table
            or not body
            or deeper > depth
            or line.raw
            or (item and ordered)
            or _BREAKING_ITEM.match(body)
            or _FENCE.match(body)
            or _starts_block(body, 0)
        ):
            breaks.append(number)
        closed = alone or line.raw or not body
        ordered = bool(body) and (ordered or item)
        depth = deeper
    return breaks


def _continue(stack: list[int], line: str) -> tuple[int, int]:
    """How many of the open containers `line` stays in, and where its own content begins."""
    pos = 0
    for count, indent in enumerate(stack):
        if indent == _IN_QUOTE:
            quote = _QUOTE.match(line, pos)
            if not quote:
                return count, pos
            pos = quote.end()
        elif line.startswith(" " * indent, pos):
            pos += indent
        elif not line[pos:].strip():
            pos = len(line)
        else:
            return count, pos
    return len(stack), pos


def _starts_block(line: str, pos: int) -> bool:
    """Whether the line ends a paragraph rather than lazily carrying it on."""
    starts = [_HEADING, _RULE, _HTML_BLOCK, *(start for start, _ in _HTML_UNTIL)]
    return any(start.match(line, pos) for start in starts)

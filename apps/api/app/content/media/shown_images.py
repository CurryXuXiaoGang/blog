"""Which of this site's images a post's text shows, in the order written (design D7, D25).

Not a Markdown parser: it knows what keeps an image from being shown. The text is a writer's, so
it is read once from start to end: whatever has to be looked up ahead is indexed first, or
remembered once it has failed.
"""

from __future__ import annotations

import html
import re
import uuid
from bisect import bisect_left, bisect_right
from dataclasses import dataclass, field

# however many an author writes, one post makes the list look up no more than this (design D10)
MAX_CANDIDATES = 5

_LOCAL = re.compile(r"/media/([0-9a-f]{32})-[0-9]{1,5}x[0-9]{1,5}\.(?:jpg|png|webp|gif)")
_MAX_ADDRESS = 100

# the containers a line starts with, and what can start a block inside them
_MARKER = re.compile(r"(?:[-+*]|[0-9]{1,9}[.)])(?=[ \t]|$)")
_INDENT = re.compile(r"[ \t]*")
_FENCE = re.compile(r"`{3,}|~{3,}")
_HEADING = re.compile(r"#{1,6}(?:[ \t]|$)")
_RULE = re.compile(r"[-=*_][-=*_ \t]*$")
_DEFINITION = re.compile(
    r"\[(?!\^)(?:\\.|[^\[\]\\])+\]:[ \t]*(?:<[^<>]*>|[^ \t]+)"
    r"""(?:[ \t]+(?:"[^"]*"|'[^']*'|\([^()]*\)))?[ \t]*$"""
)
_RAW_TEXT = re.compile(r"<(?:script|pre|style|textarea)(?=[ \t>]|$)", re.IGNORECASE)
_RAW_TEXT_END = re.compile(r"</(?:script|pre|style|textarea)>", re.IGNORECASE)
_BLOCK_TAG = re.compile(
    r"</?(?:address|article|aside|base|basefont|blockquote|body|caption|center|col|colgroup|dd|"
    r"details|dialog|dir|div|dl|dt|fieldset|figcaption|figure|footer|form|frame|frameset|h[1-6]|"
    r"head|header|hr|html|iframe|legend|li|link|main|menu|menuitem|nav|noframes|ol|optgroup|"
    r"option|p|param|search|section|summary|table|tbody|td|tfoot|th|thead|title|tr|track|ul)"
    r"(?=[ \t/>]|$)",
    re.IGNORECASE,
)

_SPECIAL = re.compile(r"!\[|[\\`<\[\]]")
_ESCAPABLE = frozenset("!\"#$%&'()*+,-./:;<=>?@[\\]^_`{|}~")
_TICKS = re.compile(r"`+")
_MARKS = re.compile(r"""\\.|[()"']|\s+""", re.DOTALL)
_ANGLED = re.compile(r"<([^<>\n]*)>")
_TAG_NAME = re.compile(r"<([A-Za-z][A-Za-z0-9-]*)")
_END_TAG = re.compile(r"</[A-Za-z][A-Za-z0-9-]*\s*>")
_AUTOLINK = re.compile(r"<[A-Za-z][A-Za-z0-9+.-]+:[^\s<>]*>")
_SPACE = re.compile(r"\s+")
_TAG_CLOSE = re.compile(r"/?>")
_ATTRIBUTE_NAME = re.compile(r"[A-Za-z_:][A-Za-z0-9_.:-]*")
_EQUALS = re.compile(r"\s*=\s*")
_UNQUOTED = re.compile(r"""[^\s"'=<>`]+""")
# what these hold is never shown as part of the page
_UNSHOWN = {
    name: re.compile(rf"</{name}(?=[\s/>])", re.IGNORECASE)
    for name in (
        "iframe",
        "noembed",
        "noframes",
        "script",
        "style",
        "template",
        "textarea",
        "title",
        "xmp",
    )
}
_COMMENT_END = re.compile("-->")

_Image = tuple[str, uuid.UUID]


@dataclass
class _Literal:
    """A fenced code block or a raw HTML block that is still open."""

    fence: str = ""  # empty for HTML
    end: re.Pattern[str] | None = None  # of HTML that a blank line does not end
    lines: list[str] = field(default_factory=list)


@dataclass
class _Found:
    images: list[_Image] = field(default_factory=list)
    # set inside a comment or an unshown element: nothing counts until it is found
    until: re.Pattern[str] | None = None

    def add(self, address: str) -> None:
        if len(address) <= _MAX_ADDRESS and (local := _LOCAL.fullmatch(address)):
            self.images.append((address, uuid.UUID(local[1])))


class _Lookahead:
    """Where brackets, quotes and spaces are, so that none is searched for twice."""

    def __init__(self, text: str) -> None:
        self.closing: dict[int, int] = {}  # of each "(" that is closed
        self.parens: list[int] = []  # the ")"
        self.quotes: dict[str, list[int]] = {'"': [], "'": []}
        self.starts: list[int] = []  # of each run of white space
        self.ends: list[int] = []
        open_parens: list[int] = []
        for mark in _MARKS.finditer(text):
            found, at = mark[0], mark.start()
            if found == "(":
                open_parens.append(at)
            elif found == ")":
                self.parens.append(at)
                if open_parens:
                    self.closing[open_parens.pop()] = at
            elif found in self.quotes:
                self.quotes[found].append(at)
            elif found[0] != "\\":
                self.starts.append(at)
                self.ends.append(mark.end())

    def skip_space(self, at: int) -> int:
        run = bisect_right(self.starts, at) - 1
        return self.ends[run] if run >= 0 and at < self.ends[run] else at

    def next_space(self, at: int) -> int | None:
        run = bisect_left(self.starts, at)
        return self.starts[run] if run < len(self.starts) else None


def _link_target(text: str, opening: int, ahead: _Lookahead) -> tuple[str, int] | None:
    """The address in the "(...)" at `opening`, and where that ends."""
    at = ahead.skip_space(opening + 1)
    if angled := _ANGLED.match(text, at):
        address, at = angled[1], angled.end()
    else:
        closing, space = ahead.closing.get(opening), ahead.next_space(at)
        if closing is not None and (space is None or closing < space):
            end = closing
        elif space is not None:
            end = space
        else:
            return None
        # too long to be ours: not copied, however long
        address, at = text[at : min(end, at + _MAX_ADDRESS + 1)], end
    at = ahead.skip_space(at)
    mark = text[at : at + 1]
    if mark in ('"', "'", "("):
        marks = ahead.parens if mark == "(" else ahead.quotes[mark]
        next_mark = bisect_right(marks, at)
        if next_mark == len(marks):
            return None
        at = ahead.skip_space(marks[next_mark] + 1)
    return (address, at + 1) if text[at : at + 1] == ")" else None


def _tag(text: str, start: int, dead: set[int]) -> tuple[str, str | None, int] | None:
    """The name, the `src` and the end of the start tag at `start`.

    What follows a place between two attributes does not depend on where the tag began, so a
    place that led nowhere is remembered in `dead`.
    """
    named = _TAG_NAME.match(text, start)
    if not named:
        return None
    at, source = named.end(), None
    passed = []
    while at not in dead:
        passed.append(at)
        space = _SPACE.match(text, at)
        after = space.end() if space else at
        if close := _TAG_CLOSE.match(text, after):
            return named[1].lower(), source, close.end()
        attribute = _ATTRIBUTE_NAME.match(text, after) if space else None
        if not attribute:
            break
        at, value = attribute.end(), ""
        if equals := _EQUALS.match(text, at):
            at = equals.end()
            if (quote := text[at : at + 1]) in ('"', "'"):
                closing = text.find(quote, at + 1)
                if closing < 0:
                    break
                value, at = text[at + 1 : closing], closing + 1
            elif unquoted := _UNQUOTED.match(text, at):
                value, at = unquoted[0], unquoted.end()
            else:
                break
        if source is None and attribute[0].lower() == "src":
            source = value
    dead.update(passed)
    return None


def _scan(text: str, found: _Found, *, markdown: bool) -> None:
    """One block: a paragraph or a heading, or, without `markdown`, raw HTML."""
    at = 0
    if found.until:
        end = found.until.search(text)
        if not end:
            return
        found.until, at = None, end.end()
    dead: set[int] = set()
    ahead: _Lookahead | None = None
    ticks: dict[int, list[int]] | None = None
    # the "[" and "![" still open: whether an image, and how many images came before it
    brackets: list[tuple[bool, int]] = []
    no_links_below = 0  # a link holds no link
    while special := _SPECIAL.search(text, at):
        token, start = special[0], special.start()
        at = special.end()
        if token == "<":
            if text.startswith("<!--", start):
                end = _COMMENT_END.search(text, start + 2)
                if not end:
                    found.until = _COMMENT_END
                    return
                at = end.end()
            elif tag := _tag(text, start, dead):
                name, source, at = tag
                if name == "img" and source is not None and len(source) <= _MAX_ADDRESS:
                    found.add(html.unescape(source))
                elif closer := _UNSHOWN.get(name):
                    end = closer.search(text, at)
                    if not end:
                        # a sentence may only mention the tag: the page shows what comes after
                        if not markdown or name == "template":
                            found.until = closer
                        return
                    at = end.end()
            elif other := _END_TAG.match(text, start) or _AUTOLINK.match(text, start):
                at = other.end()
        elif not markdown:
            continue
        elif token == "\\":
            if text[at : at + 1] in _ESCAPABLE:
                at += 1
        elif token == "`":
            if ticks is None:
                ticks = {}
                for run in _TICKS.finditer(text):
                    ticks.setdefault(len(run[0]), []).append(run.start())
            opening = _TICKS.match(text, start)
            assert opening
            length, at = len(opening[0]), opening.end()
            closers = ticks.get(length, [])
            closer_index = bisect_left(closers, at)
            if closer_index < len(closers):
                at = closers[closer_index] + length
        elif token in ("[", "!["):
            brackets.append((token == "![", len(found.images)))
        elif brackets:  # "]"
            image, before = brackets.pop()
            active = image or len(brackets) >= no_links_below
            no_links_below = min(no_links_below, len(brackets))
            if not active or text[at : at + 1] != "(":
                continue
            ahead = ahead or _Lookahead(text)
            if target := _link_target(text, at, ahead):
                address, at = target
                if image:
                    del found.images[before:]  # the alternative text shows no image
                    found.add(address)
                else:
                    no_links_below = len(brackets)


def _blank(line: str, at: int) -> bool:
    indent = _INDENT.match(line, at)
    assert indent
    return indent.end() == len(line)


def _columns(line: str, at: int) -> tuple[int, int]:
    """The width of the white space at `at`, and where it ends."""
    indent = _INDENT.match(line, at)
    assert indent
    return len(indent[0].expandtabs(4)), indent.end()


def _after_quote(line: str, at: int) -> tuple[int, int]:
    """`_columns` after the ">" at `at`, less the one space that belongs to it."""
    width, content = _columns(line, at + 1)
    return max(0, width - 1), content


def _break_starts(line: str) -> tuple[str, range]:
    """The mark of the thematic break that the line may end in, and where that can begin."""
    mark = line.rstrip(" \t")[-1:]
    if mark not in ("-", "*"):
        return mark, range(0)
    third = len(line)  # a break holds at least three
    for _ in range(3):
        third = line.rfind(mark, 0, third)
        if third < 0:
            return mark, range(0)
    return mark, range(len(line.rstrip(mark + " \t")), third + 1)


class _Blocks:
    def __init__(self) -> None:
        self.found = _Found()
        self.paragraph: list[str] = []
        self.literal: _Literal | None = None
        # the open block quotes (None) and list items (the columns their content is indented by)
        self.containers: list[int | None] = []
        self.quotes: list[int] = []  # where the quotes are in `containers`
        self.empty_item = False  # the innermost container is a list item with nothing in it yet

    def flush(self) -> None:
        if self.paragraph:
            _scan("\n".join(self.paragraph), self.found, markdown=True)
            self.paragraph = []

    def close(self) -> None:
        literal, self.literal = self.literal, None
        if literal and not literal.fence:
            _scan("\n".join(literal.lines), self.found, markdown=False)

    def _match(self, line: str) -> tuple[int, int, int]:
        """How many of the open containers the line is in, and `_columns` of what follows."""
        width, at = _columns(line, 0)
        matched = 0
        while matched < len(self.containers):
            if at == len(line):
                # a blank line stays in every list item, up to the next quote
                quote = bisect_left(self.quotes, matched)
                end = self.quotes[quote] if quote < len(self.quotes) else len(self.containers)
                return end, width, at
            indent = self.containers[matched]
            if indent is not None:
                if width < indent:
                    break
                width -= indent
            elif width <= 3 and line[at] == ">":
                width, at = _after_quote(line, at)
            else:
                break
            matched += 1
        return matched, width, at

    def _open(
        self, line: str, width: int, at: int, same: bool
    ) -> tuple[list[int | None], int, int]:
        """The containers that the line opens; `same` if it has left none."""
        opened: list[int | None] = []
        breaks: tuple[str, range] | None = None  # looked up once, however many markers
        while width <= 3 and at < len(line):
            if line[at] == ">":
                opened.append(None)
                width, at = _after_quote(line, at)
                continue
            marker = _MARKER.match(line, at)
            if not marker:
                break
            breaks = breaks or _break_starts(line)
            if line[at] == breaks[0] and at in breaks[1]:
                break
            after, content = _columns(line, marker.end())
            empty = content == len(line)
            # not every marker may interrupt a paragraph
            interrupts = not empty and (not marker[0][0].isdigit() or marker[0][:-1] == "1")
            if self.paragraph and same and not opened and not interrupts:
                break
            # from five columns on, all but one of them are the content's own indentation
            spaces = 1 if empty or after > 4 else after
            opened.append(width + len(marker[0]) + spaces)
            width, at = max(0, after - spaces), content
        return opened, width, at

    def read(self, line: str) -> None:
        matched, width, at = self._match(line)
        all_matched = matched == len(self.containers)
        if self.literal:
            if all_matched and self._continue(line, width, at):
                return
            self.close()
        opened, width, at = self._open(line, width, at, all_matched)
        blank = at == len(line)
        # a paragraph goes on without the markers of its containers
        lazy = self.paragraph and not blank and not opened and not all_matched
        if lazy and (width >= 4 or not self._interrupts(line, at)):
            self.paragraph.append(line[at:])
            return
        if opened or not all_matched:
            self.flush()
            del self.containers[matched:]
            del self.quotes[bisect_left(self.quotes, matched) :]
            for container in opened:
                if container is None:
                    self.quotes.append(len(self.containers))
                self.containers.append(container)
            self.empty_item = blank and bool(opened) and opened[-1] is not None
        elif self.empty_item:
            if blank:
                self.containers.pop()  # an item cannot begin with two blank lines
            self.empty_item = False
        if blank:
            self.flush()
        elif width >= 4:
            # indented code, unless it only continues a paragraph
            if self.paragraph:
                self.paragraph.append(line[at:])
        else:
            self._start(line, at)

    def _continue(self, line: str, width: int, at: int) -> bool:
        """Whether the line belongs to the open code or HTML block."""
        literal = self.literal
        assert literal
        if literal.fence:
            closing = _FENCE.match(line, at)
            if (
                closing
                and width <= 3
                and closing[0].startswith(literal.fence)
                and _blank(line, closing.end())
            ):
                self.literal = None
            return True
        if at == len(line) and not literal.end:
            return False
        literal.lines.append(line[at:])
        if literal.end and literal.end.search(line, at):
            self.close()
        return True

    def _interrupts(self, line: str, at: int) -> bool:
        """Whether the line ends a paragraph that it does not share the containers of."""
        fence = _FENCE.match(line, at)
        if fence and not (fence[0][0] == "`" and "`" in line[fence.end() :]):
            return True
        return bool(
            _HEADING.match(line, at)
            or _RULE.match(line, at)
            or _RAW_TEXT.match(line, at)
            or line.startswith("<!--", at)
            or _BLOCK_TAG.match(line, at)
        )

    def _start(self, line: str, at: int) -> None:
        """A line that may open a block of its own; `at` is where its text begins."""
        fence = _FENCE.match(line, at)
        if fence and not (fence[0][0] == "`" and "`" in line[fence.end() :]):
            self.flush()
            self.literal = _Literal(fence=fence[0])
            return
        end: re.Pattern[str] | None = None
        if _RAW_TEXT.match(line, at):
            end = _RAW_TEXT_END
        elif line.startswith("<!--", at):
            end = _COMMENT_END
        elif not _BLOCK_TAG.match(line, at):
            # any other tag alone on its line, which does not interrupt a paragraph
            alone = None
            if not self.paragraph and line.startswith("<", at):
                tag = _tag(line, at, set())
                closing = tag[2] if tag else None
                if closing is None and (other := _END_TAG.match(line, at)):
                    closing = other.end()
                alone = closing is not None and _blank(line, closing)
            if not alone:
                self._text(line, at)
                return
        self.flush()
        self.literal = _Literal(end=end, lines=[line[at:]])
        if end and end.search(line, at):
            self.close()

    def _text(self, line: str, at: int) -> None:
        if _HEADING.match(line, at):
            self.flush()
            _scan(line[at:], self.found, markdown=True)
        elif _RULE.match(line, at):
            self.flush()
        elif self.paragraph or not _DEFINITION.match(line, at):
            self.paragraph.append(line[at:])


def cover_candidates(body: str) -> list[_Image]:
    """The first images that the text shows from this site, as (address, id), each once."""
    blocks = _Blocks()
    for line in body.replace("\r\n", "\n").replace("\r", "\n").split("\n"):
        blocks.read(line)
    blocks.close()
    blocks.flush()
    return list(dict.fromkeys(blocks.found.images))[:MAX_CANDIDATES]

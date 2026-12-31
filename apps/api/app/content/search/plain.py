"""The text a reader sees in a post, taken from its Markdown.

The site is the standard: it turns Markdown (GFM) into HTML, reads that again by the HTML rules
and drops what its allow list does not hold. The same three steps happen here, on text alone.
For broken Markdown and rare nesting the two may differ, and more or less is found than the page
shows (design D5).
"""

from __future__ import annotations

import re
from collections.abc import Callable, Sequence
from html.parser import HTMLParser

from markdown_it import MarkdownIt
from markdown_it.common.html_re import close_tag, open_tag
from markdown_it.rules_block import (
    StateBlock,
    blockquote,
    code,
    fence,
    heading,
    hr,
    html_block,
    list_block,
    reference,
    table,
)
from markdown_it.rules_inline import StateInline, strikethrough
from markdown_it.token import Token

from app.content.search.budget import CpuBudget

# ASCII only, so that Chinese text written right after an address still counts
URL = re.compile(r"https?://[A-Za-z0-9\-._~:/?#\[\]@!$&'()*+,;=%]+")
_ADDRESS = re.compile(rf"(?i:{URL.pattern}|www\.[A-Za-z0-9\-._~:/?#@!$&'()*+,;=%]+)")

_TAG_ALONE = re.compile(rf"(?:{open_tag}|{close_tag})[ \t]*$", re.MULTILINE)
# the row under the heading of a table; dashes alone would underline a heading instead
_ONE_COLUMN = re.compile(r"(?!-+\s*$)\|?[ \t]*:?-+:?[ \t]*\|?\s*")
_FOOTNOTE = re.compile(r"\[\^((?:\\[\[\]\\]|[^\[\]\s]){1,999})\]")
_FOOTNOTE_INDENT = 4

# Any other tag may start a new line on the page, so the words around it are kept apart.
_WITHIN_A_LINE = re.compile(
    "a|b|code|del|em|i|ins|kbd|q|rp|rt|ruby|s|samp|span|strike|strong|sub|sup|tt|var"
)
# The site removes these with their content; a browser never shows a template's.
_REMOVED = frozenset({"script", "style", "template"})
# Inside these a browser reads the content of <title>, <style> and the like as ordinary HTML.
_NO_RAW_TEXT = frozenset({"svg", "math", "select"})


class _Markdown(MarkdownIt):
    """The site's Markdown. Only text is taken from it, so any address will do."""

    def validateLink(self, url: str) -> bool:  # noqa: N802
        return True

    def normalizeLink(self, url: str) -> str:  # noqa: N802
        return url

    def normalizeLinkText(self, link: str) -> str:  # noqa: N802
        return link


type _BlockRule = Callable[[StateBlock, int, int, bool], bool]


def _unless_continued(rule: _BlockRule) -> _BlockRule:
    """A line that quotes have taken as more of their paragraph (a negative indent) starts nothing.

    The library asks again inside nested quotes, and would show an indented comment as code.
    """

    def checked(state: StateBlock, line: int, end_line: int, silent: bool) -> bool:
        return not (silent and state.sCount[line] < 0) and rule(state, line, end_line, silent)

    return checked


def _html_block(state: StateBlock, line: int, end_line: int, silent: bool) -> bool:
    """On the site any tag alone on its line also ends a table, and a paragraph if it leaves a
    quote or list."""
    if (
        silent
        and (state.parentType in ("blockquote", "table") or state.sCount[line] < state.blkIndent)
        and not state.is_code_block(line)
        and _TAG_ALONE.match(state.src, state.bMarks[line] + state.tShift[line])
    ):
        # <div> and the like are ordinary blocks, which may end any paragraph
        if state.parentType != "table" and not html_block(state, line, end_line, True):
            state.env["left_by_tag"] = line, state.blkIndent
        return True
    left_at, indent = state.env.get("left_by_tag", (-1, 0))
    if not silent and left_at == line and not _goes_back(state, line + 1, end_line, indent):
        # there the tag is a block of one line, unless the next line is in the quote or list again
        state.line = line + 1
        state.push("html_block", "", 0).content = state.getLines(line, line + 1, 0, True)
        return True
    # right below a reference the site reads on as a paragraph, which not every tag can end
    below_reference = not silent and _below_reference(state, line)
    if below_reference and not html_block(state, line, end_line, True):
        return False
    return html_block(state, line, end_line, silent)


def _goes_back(state: StateBlock, line: int, end_line: int, indent: int) -> bool:
    if line >= end_line or state.isEmpty(line):
        return False
    begin = state.bMarks[line] + state.tShift[line]
    return state.src[begin] == ">" or 0 < indent <= state.sCount[line]


_EMPTY_ITEM = re.compile(r"(?:[-+*]|\d{1,9}[.)])[ \t]*$", re.MULTILINE)


def _list(state: StateBlock, line: int, end_line: int, silent: bool) -> bool:
    """On the site an empty item cannot cut a paragraph or indented code short, not even when a
    quote or list that opens on the same line stands in between."""
    if not silent and _EMPTY_ITEM.match(state.src, state.bMarks[line] + state.tShift[line]):
        before = len(state.tokens) - 1
        while before >= 0 and state.tokens[before].nesting > 0:
            opened = state.tokens[before].map
            if not opened or opened[0] != line:
                break
            before -= 1
        if before >= 0:
            last = state.tokens[before]
            text = state.tokens[before - 1].map if last.type == "paragraph_close" else None
            if last.type == "code_block" or (text and text[1] == line):
                return False
    return list_block(state, line, end_line, silent)


def _one_column_table(state: StateBlock, line: int, end_line: int, silent: bool) -> bool:
    """The library's table wants a "|" in the heading row; on the site one column needs none."""
    if line + 1 >= end_line or state.sCount[line] < 0:
        return False
    begin, indent, end = state.bMarks[line], state.tShift[line], state.eMarks[line]
    heading_row = state.src[begin + indent : end]
    below = state.src[state.bMarks[line + 1] + state.tShift[line + 1] : state.eMarks[line + 1]]
    if "|" in heading_row or not _ONE_COLUMN.fullmatch(below):
        return False
    # the library reads "x|" as the heading, kept once behind the source: changing the source for
    # every table would copy it each time
    if "cell" not in state.env:
        state.env["cell"] = len(state.src) + 1
        state.src += "\nx|"
    cell = state.env["cell"]
    first = len(state.tokens)
    state.bMarks[line], state.tShift[line], state.eMarks[line] = cell, 0, cell + 2
    found = table(state, line, end_line, silent)
    state.bMarks[line], state.tShift[line], state.eMarks[line] = begin, indent, end
    if found and not silent:
        inline = next(token for token in state.tokens[first:] if token.type == "inline")
        inline.content = heading_row.strip()
    return found


def _reference(state: StateBlock, line: int, end_line: int, silent: bool) -> bool:
    found = reference(state, line, end_line, silent)
    if found and not silent:
        state.env["after_reference"] = state.line, state.level
    return found


def _below_reference(state: StateBlock, line: int) -> bool:
    after, level = state.env.get("after_reference", (-1, 0))
    return bool(after == line and state.level <= level)  # not in a list that opens on this line


def _code(state: StateBlock, line: int, end_line: int, silent: bool) -> bool:
    """Not right below the address of a reference, where the site reads on as a paragraph."""
    return not _below_reference(state, line) and code(state, line, end_line, silent)


def _footnote_definition(state: StateBlock, line: int, end_line: int, silent: bool) -> bool:
    """`[^label]: text`, with the lines indented below it."""
    if state.is_code_block(line):
        return False
    begin = state.bMarks[line] + state.tShift[line]
    found = _FOOTNOTE.match(state.src, begin, state.eMarks[line])
    if not found or not state.src.startswith(":", found.end()):
        return False
    if silent:
        return True

    label = _label(found[1])
    state.env.setdefault("footnotes", set()).add(label)
    opening = state.push("footnote_open", "", 1)
    opening.meta["label"] = label
    opening.map = [line, line + 1]
    before = state.bMarks[line], state.tShift[line], state.sCount[line], state.parentType
    state.blkIndent += _FOOTNOTE_INDENT
    # the line now begins at its text; however far that is from the colon, it is not indented code
    state.bMarks[line] = state.skipSpaces(found.end() + 1)
    state.tShift[line] = 0
    state.sCount[line] = state.blkIndent
    state.parentType = "footnote"
    state.md.block.tokenize(state, line, end_line)
    state.blkIndent -= _FOOTNOTE_INDENT
    state.bMarks[line], state.tShift[line], state.sCount[line], state.parentType = before
    state.push("footnote_close", "", -1)
    return True


def _footnote_reference(state: StateInline, silent: bool) -> bool:
    found = _FOOTNOTE.match(state.src, state.pos, state.posMax)
    if not found or _label(found[1]) not in state.env.get("footnotes", ()):
        return False  # without a definition it is ordinary text
    if not silent:
        state.push("footnote_reference", "", 0).meta["label"] = _label(found[1])
    state.pos = found.end()
    return True


def _label(text: str) -> str:
    return text.lower().upper()


_TILDE, _TWO_TILDES = ord("~"), -ord("~")


def _strikethrough(state: StateInline, silent: bool) -> bool:
    """The library's, except that `~` never pairs with `~~`, so that neither hides the other."""
    known = len(state.delimiters)
    found = strikethrough.tokenize(state, silent)
    for delimiter in state.delimiters[known:]:
        if state.tokens[delimiter.token].content == "~~":
            delimiter.marker = _TWO_TILDES
    return found


def _strikethrough_paired(state: StateInline) -> None:
    for part in [state.delimiters, *(meta["delimiters"] for meta in state.tokens_meta if meta)]:
        for delimiter in part:
            if delimiter.marker == _TWO_TILDES:
                delimiter.marker = _TILDE


def _block_check(state: StateBlock, _line: int, _end_line: int, _silent: bool) -> bool:
    """Recognises nothing: the parser asks every rule at every step, and this one may stop it."""
    state.env["budget"].check()
    return False


def _inline_check(state: StateInline, _silent: bool) -> bool:
    state.env["budget"].check()
    return False


# what a block of its own may cut short; these lists repeat the library's
_INTERRUPTS = ["paragraph", "reference", "blockquote"]
# Deeper than 20, the content of quotes and lists is left out and brackets count as text. The time
# taken grows with this limit (design D5).
_MARKDOWN = _Markdown(
    "commonmark", {"maxNesting": 20, "tasklists": True, "strikethrough_single_tilde": True}
).enable(["table", "strikethrough"])
_MARKDOWN.block.ruler.before(
    "reference",
    "footnote_definition",
    _footnote_definition,
    {"alt": _INTERRUPTS},
)
_MARKDOWN.inline.ruler.before("link", "footnote_reference", _footnote_reference)
for _name, _rule, _interrupts in (
    ("fence", fence, [*_INTERRUPTS, "list"]),
    ("blockquote", blockquote, [*_INTERRUPTS, "list"]),
    ("hr", hr, [*_INTERRUPTS, "list"]),
    ("list", _list, _INTERRUPTS),
    ("html_block", _html_block, _INTERRUPTS),
    ("heading", heading, _INTERRUPTS),
):
    _MARKDOWN.block.ruler.at(_name, _unless_continued(_rule), {"alt": _interrupts})
_MARKDOWN.block.ruler.at("reference", _reference)
_MARKDOWN.block.ruler.at("code", _code)
_MARKDOWN.block.ruler.before(
    "lheading", "one_column_table", _one_column_table, {"alt": ["paragraph", "reference"]}
)
_MARKDOWN.inline.ruler.at("strikethrough", _strikethrough)
_MARKDOWN.inline.ruler2.before("strikethrough", "strikethrough_paired", _strikethrough_paired)
_MARKDOWN.block.ruler.before("table", "check", _block_check, {"alt": [*_INTERRUPTS, "list"]})
_MARKDOWN.inline.ruler.before("text", "check", _inline_check)


class _Page(HTMLParser):
    """Collects what is seen of the page, fed with its Markdown text and its raw HTML in turn."""

    def __init__(self, budget: CpuBudget) -> None:
        super().__init__()
        self._support_cdata = False  # in HTML, "<![CDATA[" is a comment up to the next ">"
        self.check = budget.check
        self.seen: list[str] = []
        self.referred: list[str] = []  # labels of footnotes, in the order the page numbers them
        self._numbers: dict[str, int] = {}
        self._prose: list[str] = []
        self._templates = 0
        self._removing = ""  # the script or style that is open
        self._script: list[str] = []
        self._no_raw_text: list[str] = []

    def updatepos(self, i: int, j: int) -> int:
        # called for every piece of HTML; the line numbers it would keep are not needed
        self.check()
        return j

    def html(self, source: str) -> None:
        if self.cdata_elem and source.startswith("</") and self.cdata_elem not in source.lower():
            self.handle_data(" ")
            return  # the site loses part of an end tag inside <title> and the like
        self.feed(source)
        self.close()  # what is left unfinished ends here, as it does on the site

    def code(self, text: str) -> None:
        """Verbatim: an address in code is searched for like any other code."""
        if not self._hidden():
            self.end_prose()
            self.seen.append(text)

    def image(self, description: str) -> None:
        self.start_element()
        # inside <title>, <select> and the like there is no image, and so no description
        if not self.cdata_elem and not self._no_raw_text:
            self.handle_data(f" {description} ")

    def note_number(self, label: str) -> str:
        if label not in self._numbers:
            self.referred.append(label)
            self._numbers[label] = len(self.referred)
        return str(self._numbers[label])

    def end_prose(self) -> None:
        # joined first: an address may go on across what Markdown took for emphasis
        self.seen.append(_ADDRESS.sub(" ", "".join(self._prose)))
        self._prose.clear()

    def start_element(self) -> None:
        """An element made from Markdown opens. If a <script>, <title> or the like is unfinished,
        its own end tag no longer counts on the site; only `end_element` ends it."""
        if self.cdata_elem:
            super().set_cdata_mode("plaintext")

    def end_element(self) -> None:
        """An element made from Markdown closes, and with it an unfinished <script> and the like."""
        if not self._no_raw_text:
            self.clear_cdata_mode()
            self._removing = ""

    def _hidden(self) -> bool:
        return bool(self._templates or self._removing)

    def handle_data(self, data: str) -> None:
        if self._removing == "script":
            self._script.append(data)
        if not self._hidden():
            self._prose.append(data)

    def handle_starttag(self, tag: str, attrs: Sequence[tuple[str, str | None]]) -> None:
        if tag in _NO_RAW_TEXT:
            self._no_raw_text.append(tag)
        if tag == "template":
            self._templates += 1
        elif tag in _REMOVED and not self._removing:
            self._removing = tag
            self._script.clear()
        if tag == "img":
            self.image(dict(attrs).get("alt") or "")
        elif not _WITHIN_A_LINE.fullmatch(tag):
            self.handle_data(" ")

    def handle_startendtag(self, tag: str, attrs: Sequence[tuple[str, str | None]]) -> None:
        # in HTML the slash means nothing: <script/> still opens a script
        self.handle_starttag(tag, attrs)

    def handle_endtag(self, tag: str) -> None:
        if tag in self._no_raw_text:
            while self._no_raw_text.pop() != tag:
                pass
        if tag == "template":
            self._templates = max(0, self._templates - 1)
        elif tag == self._removing and not _goes_on("".join(self._script)):
            self._removing = ""
        self._script.clear()
        if not _WITHIN_A_LINE.fullmatch(tag):
            self.handle_data(" ")

    def set_cdata_mode(self, elem: str, *, escapable: bool = False) -> None:
        if not self._no_raw_text:
            super().set_cdata_mode(elem, escapable=escapable)


def _goes_on(script: str) -> bool:
    """Whether `</script>` only ends a <script> written inside a comment of the script."""
    comment = script.find("<!--", script.rfind("-->") + 1)
    return comment >= 0 and "<script" in script[comment:].lower()


def plain_text(markdown: str, budget: CpuBudget) -> str:
    """What a reader sees: code verbatim, everything else without markup and addresses.

    Raises OverBudgetError when it takes too long.
    """
    tokens = _MARKDOWN.parse(markdown.removeprefix("\ufeff"), {"budget": budget})
    body, notes = _split_footnotes(tokens)
    page = _Page(budget)
    _show(body, page)
    # only the notes that are referred to; the list grows as those refer to more
    for label in page.referred:
        _show(notes[label], page)
    page.end_prose()
    return " ".join("".join(page.seen).split())


def _split_footnotes(tokens: list[Token]) -> tuple[list[Token], dict[str, list[Token]]]:
    body: list[Token] = []
    notes: dict[str, list[Token]] = {}
    open_parts = [body]
    for token in tokens:
        if token.type == "footnote_open":
            note: list[Token] = []
            notes.setdefault(token.meta["label"], note)  # the first of a label is the one shown
            open_parts.append(note)
        elif token.type == "footnote_close":
            open_parts.pop()
            if len(open_parts) > 1:
                # the site may leave out what follows a definition inside another
                open_parts[-1] = []
        else:
            open_parts[-1].append(token)
    return body, notes


def _show(tokens: list[Token], page: _Page) -> None:
    for token in tokens:
        page.check()
        if token.type == "inline":
            _show_line(token.children or [], page)
            continue
        page.handle_data(" ")
        if token.type == "html_block":
            page.html(token.content)
            page.handle_data(" ")
        elif token.type in ("fence", "code_block"):
            page.code(token.content)
            page.end_element()
            page.handle_data(" ")
        elif token.nesting < 0 and not token.hidden:
            page.end_element()
        elif not token.hidden:
            page.start_element()


def _show_line(tokens: list[Token], page: _Page) -> None:
    address = False
    for token in tokens:
        page.check()
        if token.type == "html_inline":
            page.html(token.content)
        elif token.type == "code_inline":
            page.code(token.content)
            page.end_element()
        elif token.type == "image":
            page.image(_description(token))
        elif token.type == "footnote_reference":
            page.handle_data(page.note_number(token.meta["label"]))
            page.end_element()
        elif token.type in ("softbreak", "hardbreak"):
            if token.type == "hardbreak":
                page.start_element()
            page.handle_data("\n")
        elif token.nesting:
            address = token.nesting > 0 and token.info == "auto"
            if address:
                page.handle_data(" ")
            if token.nesting < 0:
                page.end_element()
            else:
                page.start_element()
        elif not address:
            page.handle_data(token.content)


def _description(image: Token) -> str:
    """The alt text. Tags stay as written, as on the site; comments, which it keeps too, do not."""
    return "".join(
        _description(token) if token.type == "image" else token.content
        for token in image.children or []
        if not (token.type == "html_inline" and token.content.startswith("<!--"))
    )

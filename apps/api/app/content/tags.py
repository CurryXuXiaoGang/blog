import unicodedata
from collections.abc import Sequence

# joins the parts of an emoji; a format character like the unseen ones, but one that shows
_JOINER = "\u200d"


def _draws_nothing_alone(char: str) -> bool:
    """Space, the joiner, or a variation selector: each only changes what stands beside it."""
    code = ord(char)
    selector = 0x180B <= code <= 0x180F or 0xFE00 <= code <= 0xFE0F or 0xE0100 <= code <= 0xE01EF
    return char.isspace() or char == _JOINER or selector


def clean_name(name: str) -> str:
    """A tag as readers see it: no format characters (category Cf), which nobody can see and
    which would make unseen or look-alike tags, and single spaces. Empty when nothing shows.
    The page does the same (tagKey.ts)."""
    seen = "".join(c for c in name if c == _JOINER or unicodedata.category(c) != "Cf")
    if all(map(_draws_nothing_alone, seen)):
        return ""
    return " ".join(seen.split())


def tag_key(name: str) -> str:
    return "".join(unicodedata.normalize("NFKC", clean_name(name)).split()).casefold()


def clean_tags(raw: Sequence[str]) -> tuple[list[str], list[str]]:
    names: list[str] = []
    keys: list[str] = []
    seen: set[str] = set()
    for item in raw:
        key = tag_key(item)
        if not key or key in seen:
            continue
        seen.add(key)
        names.append(clean_name(item))
        keys.append(key)
    return names, keys

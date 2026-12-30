import unicodedata
from collections.abc import Sequence


def tag_key(name: str) -> str:
    return "".join(unicodedata.normalize("NFKC", name).split()).casefold()


def clean_tags(raw: Sequence[str]) -> tuple[list[str], list[str]]:
    names: list[str] = []
    keys: list[str] = []
    seen: set[str] = set()
    for item in raw:
        key = tag_key(item)
        if not key or key in seen:
            continue
        seen.add(key)
        names.append(" ".join(item.split()))
        keys.append(key)
    return names, keys

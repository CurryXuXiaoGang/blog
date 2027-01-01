"""Whether a pen name passes for another one (add-profile-review D10, D12, D16)."""

from __future__ import annotations

import unicodedata

from app.content.authors.confusables import CONFUSABLES

# only a whole name counts; the site owner may use all but those of a removed account
_RESERVED = (
    "curry",
    "curryxu",
    "站长",
    "站長",
    "博主",
    "管理员",
    "管理員",
    "网站管理员",
    "官方",
    "客服",
    "系统",
    "未署名",
    "unsigned",
    "已注销的作者",
    "former author",
    "admin",
    "administrator",
    "official",
    "owner",
    "webmaster",
    "support",
    "system",
    "moderator",
    "staff",
    "root",
)
_LOOK_ALIKES = str.maketrans(CONFUSABLES)
# spaces, dashes and underscores by category; dots and the emoji variation selector one by one
_IGNORED_CATEGORIES = frozenset({"Zs", "Pd", "Pc"})
_IGNORED = frozenset(".·・•‧。\ufe0f")
# minus signs, hyphen bullet and dot operators, which their category does not call dashes or dots
_IGNORED_LOOK_ALIKES = frozenset("\u2212\u02d7\u2043\u2219\u22c5")
# written together with Chinese characters, kana and Hangul, in one name, as a matter of course
_EAST_ASIAN = frozenset(
    {"CJK", "IDEOGRAPHIC", "HIRAGANA", "KATAKANA", "KATAKANA-HIRAGANA", "VERTICAL"}
    | {"BOPOMOFO", "HANGUL"}
)


def _skeleton(name: str) -> str:
    """What the name looks like; two names with the same skeleton look the same."""
    # a compatibility form may itself be in the table, so the table is applied on both sides
    decomposed = unicodedata.normalize("NFD", name).translate(_LOOK_ALIKES)
    folded = unicodedata.normalize("NFKD", decomposed).translate(_LOOK_ALIKES)
    kept = "".join(
        char
        for char in folded
        if unicodedata.category(char) not in _IGNORED_CATEGORIES
        and char not in _IGNORED | _IGNORED_LOOK_ALIKES
    )
    # a name made of ignored characters only is compared as it stands
    return kept or folded


def _skeletons(name: str) -> list[str]:
    """Of the name as it stands, then in each case: look-alikes differ between capitals and
    small letters (I and l, but not i and l)."""
    return [_skeleton(form) for form in (name, name.casefold(), name.upper(), name.title())]


def alike(new: str, old: str) -> bool:
    """Whether readers could take one of the names for the other."""
    of_new, of_old = _skeletons(new), _skeletons(old)
    return (
        of_new[0] in of_old or of_old[0] in of_new or of_new[1].casefold() == of_old[1].casefold()
    )


def is_reserved(name: str) -> bool:
    return any(alike(name, reserved) for reserved in _RESERVED)


def mixes_scripts(name: str) -> bool:
    """Whether the letters of the name come from scripts not usually written together."""
    scripts = set()
    # full-width and half-width letters are letters of their ordinary script
    for char in unicodedata.normalize("NFKC", name):
        if not unicodedata.category(char).startswith("L"):
            continue
        script = unicodedata.name(char, "?").split()[0]
        # apostrophe-like letters such as U+02BB belong to no script
        if script != "MODIFIER":
            scripts.add("EAST_ASIAN" if script in _EAST_ASIAN else script)
    return len(scripts) > 1 and scripts != {"EAST_ASIAN", "LATIN"}

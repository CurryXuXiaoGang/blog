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
# what looks like a dash, a dot or an underscore though its category says otherwise: minus signs,
# hyphen bullet and dot operators, then the rows of Unicode's table (see confusables.py) for them.
# Left out are those that are words or parts of them: Chinese characters, kana, Hangul, and letters
# of Buhid, Batak and Coptic
_IGNORED_LOOK_ALIKES = frozenset(
    "\u2212\u02d7\u2043\u2219\u22c5"
    "\u06d4\u1bf3\u2796\uaa7d\U00010191"
    "\u0701\u0702\ua4f8\ua60e\uabec\U00010a50\U0001d16d\U0001ecae"
    "\u0640\u07fa\U000145c1"
    "\u02d1\u0830\u0a76\u1427\u16eb\u2e31\ua78f\U00010101\U0001091f\U00011174\U000111c7"
    "\U000115c4\U000116b9\U00012562"
    "\u2500\u2501\u31d0\ua7f7\U0001104b"
)
# a dot to the eye as well, but a number in a name written in Arabic letters or digits
_ARABIC_ZEROS = frozenset("\u0660\u06f0")
_ARABIC = frozenset({"ARABIC", "ARABIC-INDIC", "EXTENDED"})
_DOT_ABOVE = "\u0307"
# written together with Chinese characters, kana and Hangul, in one name, as a matter of course
_EAST_ASIAN = frozenset(
    {"CJK", "IDEOGRAPHIC", "HIRAGANA", "KATAKANA", "KATAKANA-HIRAGANA", "VERTICAL"}
    | {"BOPOMOFO", "HANGUL"}
)


# letters a pen name is usually written in; `has_uncommon_letters` points the others out
_COMMON = _EAST_ASIAN | {"LATIN", "CYRILLIC", "GREEK"}
# letters drawn as another kind of letter or inside a shape
_DRAWN = ("SMALL CAPITAL", "SQUARED LATIN", "CIRCLED LATIN")


def _script(char: str) -> str:
    return unicodedata.name(char, "?").split()[0]


def _without_second_dots(name: str) -> str:
    """i and j have their dot already, and hide one more; a dotless one gets it that way. Small
    letters only: the dot of a capital is seen."""
    kept: list[str] = []
    for char in unicodedata.normalize("NFD", name):
        if char == _DOT_ABOVE and kept:
            plain = unicodedata.normalize("NFKD", kept[-1])
            looks = CONFUSABLES.get(plain, plain)
            if looks in ("i", "j"):
                kept[-1] = looks
                continue
        kept.append(char)
    return "".join(kept)


def _skeleton(name: str) -> str:
    """What the name looks like; two names with the same skeleton look the same."""
    # a compatibility form may itself be in the table, so the table is applied on both sides
    decomposed = unicodedata.normalize("NFD", name).translate(_LOOK_ALIKES)
    folded = unicodedata.normalize("NFKD", decomposed).translate(_LOOK_ALIKES)
    ignored = _IGNORED | _IGNORED_LOOK_ALIKES
    if not any(_script(char) in _ARABIC and char not in ignored | _ARABIC_ZEROS for char in folded):
        ignored |= _ARABIC_ZEROS
    kept = "".join(
        char
        for char in folded
        if unicodedata.category(char) not in _IGNORED_CATEGORIES and char not in ignored
    )
    # a name made of ignored characters only is compared as it stands
    return kept or folded


def _skeletons(name: str) -> list[str]:
    """Of the name as it stands, then in each case: look-alikes differ between capitals and
    small letters (I and l, but not i and l)."""
    name = _without_second_dots(name)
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
        script = _script(char)
        # apostrophe-like letters such as U+02BB belong to no script
        if script != "MODIFIER":
            scripts.add("EAST_ASIAN" if script in _EAST_ASIAN else script)
    return len(scripts) > 1 and scripts != {"EAST_ASIAN", "LATIN"}


def has_uncommon_letters(name: str) -> bool:
    """Whether some letter is of a kind few names here are written in: whole names can be spelled
    with those that look like another one, and no table of ours knows them."""
    # two of these are a flag; any other number is, at least in part, letters in boxes
    flag_halves = sum(_script(char) == "REGIONAL" for char in name)
    if flag_halves not in (0, 2):
        return True
    if any(drawn in unicodedata.name(char, "?") for char in name for drawn in _DRAWN):
        return True
    return any(
        unicodedata.category(char).startswith("L") and _script(char) not in _COMMON | {"MODIFIER"}
        for char in unicodedata.normalize("NFKC", name)
    )

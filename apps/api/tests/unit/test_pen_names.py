"""Which characters a pen name may hold, and which names pass for another one
(add-profile-review D7, D10-D12, D16)."""

from __future__ import annotations

import unicodedata
from itertools import combinations

import pytest

from app.content.authors import names
from app.content.authors.confusables import CONFUSABLES
from app.content.authors.service import _refused_in_a_name


@pytest.mark.parametrize(
    "name",
    [
        # nothing but combining marks
        "\u0301",
        "\u0301\u0308",
        "\u0e34",
        # blank although their category says they can be seen
        "\u2800",
        "\U0001d159",
        "\U00013441",
        "\U00013442",
        "\ufffc",
        "\U00016fe4",
        # private use and unassigned
        "\ue000",
        "\U000f0000",
        "\u0378",
        # Hangul fillers
        "\u115f",
        "\u1160",
        "\u3164",
        "\uffa0",
        # one unseen character inside or after a name
        "林\u2800一",
        "林一\u2800",
        "林\U00016fe4",
        "林\ue000一",
        "林一\u0378",
        # a combining mark that does not sit on a letter
        "1\u0301",
        "林 \u0301",
        "\u2764\u0301",
        # the emoji variation selector anywhere but right after a symbol
        "\ufe0f",
        "a\ufe0f",
        "1\ufe0f",
        "林 \ufe0f",
        "#\ufe0f\u20e3",
        "\u2764\ufe0f\ufe0f",
    ],
    ids=ascii,
)
def test_维护自己的资料__看不见的笔名(name: str) -> None:
    assert _refused_in_a_name(name)


@pytest.mark.parametrize(
    "name",
    [
        "林一",
        "田中さくら",
        "Jos\u00e9",
        "Jose\u0301",
        "Łukasz",
        "O'Neil",
        "О'Нил",
        "สมชาย ใจดี",
        "प्रिया शर्मा",
        "John Smith",
        # other spaces become one U+0020 before the name is looked at
        "林\u3000\u00a0二",
        "🌸",
        "\u2764\ufe0f",
        "👍🏽",
        "🇨🇳",
    ],
    ids=ascii,
)
def test_维护自己的资料__常见的名字都能用(name: str) -> None:
    assert not _refused_in_a_name(name)


_RESERVED = [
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
]

_PASSING_FOR_RESERVED = [
    "сurry",
    "СURRY",
    "ϹURRY",
    "ϲurry",
    "ｃｕｒｒｙ",
    "ＣＵＲＲＹ",
    "c.u-r_r y",
    "c.u r_r y",
    "Ad-min",
    "сurryxu",
    "CurryXu",
    "CuRRy",
    "οwner",
    "ОWNER",
    "officiaI",
    "OFFIClAL",
    "ADMIN",
    "ADMlN",
    "аdmin",
    "adrnin",
    "suррort",
    "站 长",
    "站⻓",
    "末署名",
    "𝐜urry",
    "cυrrу",
    "Former\u3000author",
    "ᴄurry",
    "CURRУ",
    "webrnaster",
    "cuггy",
    "ѕupport",
    "𝙲𝚄𝚁𝚁𝚈",
    "СuRRY",
    "owner.",
    "rооt",
    "r00t",
    "SYSTEM",
    "ѕystem",
    "moderаtor",
    "ѕtaff",
    "0wner",
    "系统。",
    # minus signs, hyphen bullet and dot operators are dashes and dots too
    "Ad\u2212min",
    "Ad\u02d7min",
    "Ad\u2043min",
    "c\u2219urry",
    "c\u22c5urry",
    "站\u2ed1",
]

_ORDINARY = [
    "小站长日记",
    "林一",
    "林二",
    "José",
    "Zoé",
    "Łukasz",
    "Ana María",
    "さくら",
    "田中さくら",
    "田中太郎",
    "Мария",
    "Анна",
    "Anna",
    "Мaria",
    "Γιώργος",
    "🌸",
    "👍🏽",
    "❤️",
    "...",
    "-",
    "currys",
    "curry2",
    "Owen",
    "Anya",
    "Ćurry",
    "cürry",
    "Élodie",
    "Ян",
    "O'Neil",
    "สมชาย",
    "김철수",
    "admin2",
    "周末",
    "Curry的猫",
    "Ali",
    "All",
    "Lan",
    "Tim",
    "Tina",
    "Lily",
    "作者",
    "author",
    "Nova",
    "系统之美",
    "Roots",
    "Steph",
]


def test_不能冒用的笔名__保留名清单() -> None:
    assert len(_RESERVED) == 25
    assert all(names.is_reserved(name) for name in _RESERVED)


@pytest.mark.parametrize("name", _PASSING_FOR_RESERVED, ids=ascii)
def test_不能冒用的笔名__冒充保留名的写法(name: str) -> None:
    assert names.is_reserved(name)


@pytest.mark.parametrize("name", _ORDINARY, ids=ascii)
def test_不能冒用的笔名__只是含有保留名与正常的名字能用(name: str) -> None:
    assert not names.is_reserved(name)


def test_不能冒用的笔名__正常的名字两两不撞() -> None:
    assert [pair for pair in combinations(_ORDINARY, 2) if names.alike(*pair)] == []
    assert [pair for pair in combinations(_ORDINARY, 2) if names.alike(*pair[::-1])] == []


def test_不能冒用的笔名__保留名之间互不相同() -> None:
    assert [pair for pair in combinations(_RESERVED, 2) if names.alike(*pair)] == []


@pytest.mark.parametrize(
    ("new", "old"),
    [
        ("N\u043eva", "Nova"),
        ("\u0410nna", "Anna"),
        ("nova", "Nova"),
        ("SAME", "same"),
        ("林 一", "林一"),
        ("Lan", "Ian"),
        ("Ian", "lan"),
        ("Мария", "мария"),
        ("Zoe\u0301", "Zoé"),
        ("\u2764", "\u2764\ufe0f"),
        ("Tom", "Torn"),
    ],
    ids=ascii,
)
def test_不能冒用的笔名__形近字母(new: str, old: str) -> None:
    assert names.alike(new, old)
    assert names.alike(old, new)


@pytest.mark.parametrize(("new", "old"), [("Jose", "José"), ("Ali", "All"), ("-", "...")])
def test_不能冒用的笔名__不同的名字(new: str, old: str) -> None:
    assert not names.alike(new, old)


_EXTRA_ROWS = {
    "0": "O",
    "1": "l",
    "I": "l",
    "m": "rn",
    "|": "l",
    "\u2ed3": "长",
    "\u2ed1": "長",
    "\u672b": "未",
}


def _letter_of_the_three(char: str) -> bool:
    script = unicodedata.name(char, "?").split()[0]
    return unicodedata.category(char)[0] == "L" and script in {"LATIN", "CYRILLIC", "GREEK"}


def test_不能冒用的笔名__形近字表的收录规则() -> None:
    rows = {source: target for source, target in CONFUSABLES.items() if source not in _EXTRA_ROWS}

    assert {source: CONFUSABLES.get(source) for source in _EXTRA_ROWS} == _EXTRA_ROWS
    assert len(rows) == 291
    assert [
        source
        for source, target in rows.items()
        if source.isascii()
        or unicodedata.normalize("NFD", source) != source
        or not all(map(_letter_of_the_three, source + target))
    ] == []


@pytest.mark.parametrize(
    "name",
    ["\u041caria", "Curr\u03bf", "\u041c\u03bf", "林\u041c", "Anna สมชาย"],
    ids=ascii,
)
def test_提示混用字母的笔名__混用(name: str) -> None:
    assert names.mixes_scripts(name)


@pytest.mark.parametrize(
    "name",
    [
        "Curry的猫",
        "田中さくら Sakura",
        "佐々木A",
        "サーバーA",
        "ﾀﾛｳ Taro",
        "ㄅㄆ abc",
        "김철수 Kim",
        "ｃurry",
        "Hawai\u02bbi",
        "Мария",
        "José",
        "Anna 2 🌸",
        "123",
    ],
    ids=ascii,
)
def test_提示混用字母的笔名__不算混用(name: str) -> None:
    assert not names.mixes_scripts(name)


@pytest.mark.parametrize("base", "\u203c\u2049\u2139\u3030\u303d")
def test_常见的名字都能用__类别不算符号的单个表情(base: str) -> None:
    # the only emoji but the keycaps whose first character is no symbol by category
    assert not _refused_in_a_name(f"{base}\ufe0f")
    assert not names.is_reserved(f"{base}\ufe0f")
    assert _refused_in_a_name(f"{base}\ufe0f\ufe0f")

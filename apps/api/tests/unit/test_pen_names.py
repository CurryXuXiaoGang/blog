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
    # a dotless or a dotted letter with a combining dot still looks like i
    "adm\u0131\u0307n",
    "admi\u0307n",
    "adm\u0456\u0307n",
    "off\u0131\u0307c\u0131\u0307al",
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
    "İbrahim",
    "Ibrahim",
    "Işık",
    "Isik",
    "Ismail",
    "İsmail",
    "علي١٠",
    "علي١",
    "cur一ry",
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
        ("Ism\u0061\u0131\u0307l", "Ismail"),
        ("al\u0456\u0307", "ali"),
    ],
    ids=ascii,
)
def test_不能冒用的笔名__形近字母(new: str, old: str) -> None:
    assert names.alike(new, old)
    assert names.alike(old, new)


@pytest.mark.parametrize(("new", "old"), [("Jose", "José"), ("Ali", "All"), ("-", "...")])
def test_不能冒用的笔名__不同的名字(new: str, old: str) -> None:
    assert not names.alike(new, old)


# every row of Unicode's table whose target is a dot, a dash or an underscore, and that is not
# ignored for its category already: 48 of them
_DOTS_AND_DASHES = (
    "\u06d4\u1bf3\u2796\uaa7d\U00010191"  # as -
    "\u0701\u0702\ua4f8\ua60e\uabec\U00010a50\U0001d16d\U0001ecae"  # as .
    "\u0640\u07fa\U000145c1"  # as _
    "\u02d1\u0830\u0a76\u1427\u16eb\u2e31\ua78f\U00010101\U0001091f\U00011174\U000111c7"  # as ·
    "\U000115c4\U000116b9\U00012562"
    "\u2500\u2501\u31d0\ua7f7\U0001104b"  # as a long dash
)
_ARABIC_ZEROS = "\u0660\u06f0"
# written in words: Buhid, Coptic, Batak, Hangul, Chinese and kana
_LETTERS_LIKE_DASHES = "\u174d\u2cba\u2cbb\u1bc7\u1173\u3161\uffda\u2f00\u3192\u4e00\uff70"


def test_不能冒用的笔名__官方表里的点和横线一共48个() -> None:
    listed = _DOTS_AND_DASHES + _ARABIC_ZEROS + _LETTERS_LIKE_DASHES
    assert len(listed) == len(set(listed)) == 48


@pytest.mark.parametrize("char", _DOTS_AND_DASHES + _ARABIC_ZEROS, ids=ascii)
def test_不能冒用的笔名__看着是点或横线的都忽略(char: str) -> None:
    assert names.is_reserved(f"cur{char}ry")
    assert names.alike(f"林{char}一", "林一")


@pytest.mark.parametrize("char", _LETTERS_LIKE_DASHES, ids=ascii)
def test_不能冒用的笔名__看着像横线的文字不忽略(char: str) -> None:
    assert not names.is_reserved(f"cur{char}ry")
    assert not names.alike(f"林{char}", "林")


@pytest.mark.parametrize(("zero", "one"), [("\u0660", "\u0661"), ("\u06f0", "\u06f1")], ids=ascii)
def test_不能冒用的笔名__阿拉伯文名字里的零仍是数字(zero: str, one: str) -> None:
    assert not names.alike(f"\u0639\u0644\u064a{zero}", "\u0639\u0644\u064a")
    assert not names.alike(one + zero, one)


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


@pytest.mark.parametrize(
    "name",
    [
        "\ua4da\ua4f4\ua4e3\ua4e3\ua4ec",  # curry, admin and owner, all in Lisu letters
        "\ua4ee\ua4d3\ua4df\ua4f2\ua4e0",
        "\ua4f3\ua4ea\ua4e0\ua4f0\ua4e3",
        "\u13df\u13cc",  # Cherokee
        "\u05e1\u05d5",  # Hebrew
        "\u1d04\u1d1c\u0280\u0280\u028f",  # small capitals
        "\U0001f172\U0001f184\U0001f181\U0001f181\U0001f188",  # letters in filled boxes
        "\U0001f130nna",  # and in an empty one
        "\U0001f152\U0001f164\U0001f161\U0001f161\U0001f168",  # and in filled circles
        "\U0001f1e8 \U0001f1fa \U0001f1f7 \U0001f1f7 \U0001f1fe",  # flag halves
        "林\ua4da",
    ],
    ids=ascii,
)
def test_提示少见文字的笔名__少见(name: str) -> None:
    assert not _refused_in_a_name(name)
    assert not names.is_reserved(name)
    assert names.has_uncommon_letters(name)


@pytest.mark.parametrize(
    "name",
    [
        *(
            "林一",
            "田中さくら",
            "佐々木",
            "ﾀﾛｳ",
            "김철수",
            "ㄅㄆ",
            "José",
            "Łukasz",
            "İbrahim",
            "Işık",
        ),
        *("Мария", "Γιώργος", "ｃurry", "\U0001d41curry", "Hawai\u02bbi", "Мaria", "Curry的猫"),
        *("🌸", "❤️", "👍🏽", "\U0001f1e8\U0001f1f3", "Anna 2", "123", "..."),
    ],
    ids=ascii,
)
def test_提示少见文字的笔名__不少见(name: str) -> None:
    assert not names.has_uncommon_letters(name)

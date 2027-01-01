"""Which characters a pen name may hold (add-profile-review D7)."""

from __future__ import annotations

import pytest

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

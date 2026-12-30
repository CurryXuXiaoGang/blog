import pytest

from app.content.admin_schemas import PostInput
from app.content.admin_service import check_fields
from app.content.tags import clean_tags, tag_key
from app.core.errors import ValidationFailed

# zero width space, non-joiner, marks, word joiner and BOM: nothing to see (category Cf)
_UNSEEN = "\u200b\u200c\u200e\u200f\u2060\ufeff"
_FAMILY = "\U0001f468\u200d\U0001f469\u200d\U0001f467"


@pytest.mark.parametrize("char", list(_UNSEEN))
def test_标签的限制__看不见的字符整理时去掉(char: str) -> None:
    assert clean_tags([f"{char}示{char}例{char}", "示例", char]) == (["示例"], ["示例"])
    assert tag_key(f"Fast{char}API") == "fastapi"


def test_标签的限制__组合表情保持原样() -> None:
    heart = "\u2764\ufe0f"
    assert clean_tags([_FAMILY, heart])[0] == [_FAMILY, heart]


@pytest.mark.parametrize("name", ["\u200d", "\ufe0f", "\u200d \ufe0f\u200b"])
def test_标签的限制__只剩连接符与变体选择符当作没填(name: str) -> None:
    assert clean_tags([name]) == ([], [])
    assert tag_key(name) == ""


def test_标签的限制__长度按整理后的内容算() -> None:
    check_fields(PostInput(tags=["\u200b".join("a" * 30)]))


@pytest.mark.parametrize(
    "tags",
    [
        ["a" * 31],
        ["\u200b".join("a" * 31)],
        # what is sent stays capped, however little of it can be seen
        ["a" + "\u200b" * 150],
        ["\u200b"] * 6,
        ["a\x00"],
    ],
)
def test_标签的限制__超限照样拒收(tags: list[str]) -> None:
    with pytest.raises(ValidationFailed):
        check_fields(PostInput(tags=tags))


def test_标签的限制__同一个标签的写法() -> None:
    assert clean_tags(["FastAPI", "ｆａｓｔ　api", " 机器  学习 ", "机器学习", "　"]) == (
        ["FastAPI", "机器 学习"],
        ["fastapi", "机器学习"],
    )


def test_标签随发布生效__匹配键忽略大小写全半角与空白() -> None:
    assert tag_key("ＦａｓｔＡＰＩ") == "fastapi"
    assert tag_key("Fast API") == "fastapi"
    assert tag_key("  Fast\tAPI  ") == "fastapi"
    assert tag_key("Straße") == tag_key("STRASSE")

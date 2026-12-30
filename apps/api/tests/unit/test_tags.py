from app.content.tags import clean_tags, tag_key


def test_标签的限制__同一个标签的写法() -> None:
    assert clean_tags(["FastAPI", "ｆａｓｔ　api", " 机器  学习 ", "机器学习", "　"]) == (
        ["FastAPI", "机器 学习"],
        ["fastapi", "机器学习"],
    )


def test_tag_key__全半角_大小写_空白() -> None:
    assert tag_key("ＦａｓｔＡＰＩ") == "fastapi"
    assert tag_key("Fast API") == "fastapi"
    assert tag_key("  Fast\tAPI  ") == "fastapi"

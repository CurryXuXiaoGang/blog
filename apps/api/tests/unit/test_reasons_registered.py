"""Proves: site-language / 服务器原因用界面语言.

Every Chinese sentence of the API is listed for the writing pages, so that a new one cannot
reach an English page untranslated without somebody deciding what the page says.
"""

from __future__ import annotations

import ast
import json
import re
from pathlib import Path

_API = Path(__file__).parents[2]
_LIST = _API.parent / "web/src/features/post-authoring/serverReasons.json"
_CHINESE = re.compile(r"[\u3000-\u303f\u4e00-\u9fff\uff00-\uffef]")


def _strings(tree: ast.AST) -> set[str]:
    """The string literals that are not docstrings; `{}` for each hole of an f-string."""
    skipped: set[int] = set()
    found: set[str] = set()
    # parents come before children, so docstrings and f-string parts are known when reached
    for node in ast.walk(tree):
        if isinstance(node, ast.Expr) and isinstance(node.value, ast.Constant):
            skipped.add(id(node.value))
        elif isinstance(node, ast.JoinedStr):
            skipped.update(id(part) for part in node.values)
            parts = [p.value if isinstance(p, ast.Constant) else "{}" for p in node.values]
            found.add("".join(str(part) for part in parts))
        elif (
            isinstance(node, ast.Constant)
            and isinstance(node.value, str)
            and id(node) not in skipped
        ):
            found.add(node.value)
    return {text for text in found if _CHINESE.search(text)}


def test_服务器原因用界面语言__后端中文都已登记() -> None:
    written: set[str] = set()
    for path in (_API / "app").rglob("*.py"):
        written |= _strings(ast.parse(path.read_text(encoding="utf-8")))

    registered = set(json.loads(_LIST.read_text(encoding="utf-8")))

    assert written - registered == set(), "not listed in serverReasons.json"
    assert registered - written == set(), "listed, but the API no longer says it"


def test_服务器原因用界面语言__收集时跳过文档串并记下空位() -> None:
    source = '''
def f(n):
    """文档串。"""
    return f"最多 {n} 个" "字符", "plain", "；"
'''

    assert _strings(ast.parse(source)) == {"最多 {} 个字符", "；"}

from __future__ import annotations

import re
from pathlib import Path

from tests.integration.postgres import POSTGRES_IMAGE

# docker-compose.yml is at the repository root; resolve upward from this file:
# tests/unit/ -> tests/ -> apps/api/ -> apps/ -> <repo root>
REPO_ROOT = Path(__file__).resolve().parents[4]
COMPOSE_FILE = REPO_ROOT / "docker-compose.yml"


def _compose_text() -> str:
    # Raises FileNotFoundError when docker-compose.yml does not exist yet (RED phase).
    return COMPOSE_FILE.read_text(encoding="utf-8")


def test_compose__postgres镜像与集成夹具一致() -> None:
    """postgres 服务的 image tag 必须与集成夹具常量 POSTGRES_IMAGE 相同，且不能用 latest。"""
    content = _compose_text()
    assert f"image: {POSTGRES_IMAGE}" in content, (
        f"docker-compose.yml 中未找到 image: {POSTGRES_IMAGE}（与 POSTGRES_IMAGE 常量不一致）"
    )
    assert re.search(r"image:\s+postgres:latest", content) is None, (
        "postgres 镜像 tag 不能使用 latest（arch.md §4）"
    )


def test_compose__不含邮件相关服务() -> None:
    """compose 文件不应包含任何邮件相关服务（design.md D5、D6）。"""
    content = _compose_text()
    content_lower = content.lower()
    for word in ("mailpit", "smtp"):
        assert word not in content_lower, f"docker-compose.yml 不应包含邮件相关词：{word}"
    # Use word boundary so "email" and "mailto" are not false positives.
    assert re.search(r"\bmail\b", content, re.IGNORECASE) is None, (
        "docker-compose.yml 不应包含独立的 mail 词（邮件相关服务）"
    )


def test_compose__api与migrate设置APP_ENV为local() -> None:
    """api 和 migrate 服务必须都设置 APP_ENV: local（design.md D6 (a)）。"""
    content = _compose_text()
    occurrences = content.count("APP_ENV: local")
    assert occurrences >= 2, (
        f"APP_ENV: local 应在 api 和 migrate 中各出现一次，实际出现 {occurrences} 次"
    )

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


def test_compose__postgres为16且数据卷挂在data目录() -> None:
    """本地与测试的 PostgreSQL 与线上同为 16.16（design.md D18）。"""
    assert POSTGRES_IMAGE == "postgres:16.16"
    assert "pgdata16:/var/lib/postgresql/data" in _service_block(_compose_text(), "postgres")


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


def _service_block(content: str, name: str) -> str:
    """Extract the text block for a named top-level service from docker-compose.yml.

    Uses line-by-line slicing: service keys are indented with exactly two spaces
    (``  <name>:``); a new sibling key (2-space + non-space) or any top-level key
    (0-space) ends the block.  No external parser required.
    """
    lines = content.splitlines(keepends=True)
    target = f"  {name}:\n"
    start = next((i for i, line in enumerate(lines) if line == target), None)
    if start is None:
        raise AssertionError(f"Service '{name!r}' not found in docker-compose.yml")
    result: list[str] = [lines[start]]
    for line in lines[start + 1 :]:
        # A line starting with a non-space char (top-level key, e.g. `volumes:`) or
        # exactly two spaces followed by a non-space char (sibling service key)
        # marks the end of this service block.
        if re.match(r"^(?:\S|  \S)", line):
            break
        result.append(line)
    return "".join(result)


def test_compose__api与migrate设置APP_ENV为local() -> None:
    """api 和 migrate 服务各自的 environment 块必须包含 APP_ENV: local（design.md D6 (a)）。

    Per-service check: extracts each service's text block and asserts independently,
    so a decoy occurrence elsewhere (comment, another service) cannot mask a missing setting.
    """
    content = _compose_text()
    for service in ("migrate", "api"):
        block = _service_block(content, service)
        assert "APP_ENV: local" in block, (
            f"服务 {service!r} 的 environment 块中未找到 APP_ENV: local"
        )


def test_compose与dev脚本__不含MAIL_BACKEND() -> None:
    """docker-compose.yml 与 scripts/dev.sh 的全文都不应包含 MAIL_BACKEND。"""
    compose_content = _compose_text()
    assert "MAIL_BACKEND" not in compose_content, (
        "docker-compose.yml 不应再包含 MAIL_BACKEND（邮件变量已移除）"
    )
    dev_sh = REPO_ROOT / "scripts" / "dev.sh"
    dev_content = dev_sh.read_text(encoding="utf-8")
    assert "MAIL_BACKEND" not in dev_content, (
        "scripts/dev.sh 不应再包含 MAIL_BACKEND（邮件变量已移除）"
    )


def test_compose__发布的端口只绑定本机() -> None:
    """每个 ``ports:`` 下发布的端口都必须绑定 127.0.0.1（design.md D5）。

    不解析 YAML：只认独占一行的 ``ports:`` 加块列表；其它带 ``ports`` 键的写法直接判失败。
    """
    lines = _compose_text().splitlines()
    items: list[str] = []
    for i, line in enumerate(lines):
        if line.lstrip().startswith("#") or not re.search(
            r"""(?:^|[\s{,])["']?ports["']?\s*:""", line
        ):
            continue
        assert line.strip() == "ports:", f"不支持的 ports 写法，请改为块列表：{line.strip()}"
        indent = len(line) - len(line.lstrip())
        for child in lines[i + 1 :]:
            stripped = child.strip()
            if not stripped or stripped.startswith("#"):
                continue
            child_indent = len(child) - len(child.lstrip())
            # YAML 允许列表项与 ``ports:`` 同缩进。
            if child_indent < indent or (child_indent == indent and not stripped.startswith("-")):
                break
            items.append(stripped.removeprefix("- "))
    assert len(items) >= 2, f"ports 列表项少于 2 个：{items}"
    for item in items:
        assert item.startswith('"127.0.0.1:'), f"端口未只绑定本机：{item}"


def test_作者资料功能开关__compose默认关而e2e打开() -> None:
    api = _service_block(_compose_text(), "api")
    assert "AUTHOR_PROFILES_ENABLED: ${AUTHOR_PROFILES_ENABLED:-}\n" in api
    e2e = (REPO_ROOT / "scripts" / "e2e.sh").read_text(encoding="utf-8")
    assert "\nexport AUTHOR_PROFILES_ENABLED=true\n" in e2e


def test_开放写作开关__compose默认关且e2e不打开() -> None:
    api = _service_block(_compose_text(), "api")
    assert "OPEN_WRITING_ENABLED: ${OPEN_WRITING_ENABLED:-}\n" in api
    e2e = (REPO_ROOT / "scripts" / "e2e.sh").read_text(encoding="utf-8")
    assert "OPEN_WRITING_ENABLED" not in e2e

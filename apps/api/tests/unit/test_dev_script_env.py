from __future__ import annotations

from pathlib import Path

# scripts/dev.sh is at the repository root; resolve upward from this file:
# tests/unit/ -> tests/ -> apps/api/ -> apps/ -> <repo root>
REPO_ROOT = Path(__file__).resolve().parents[4]
DEV_SH = REPO_ROOT / "scripts" / "dev.sh"


def test_dev_script__默认MAIL_BACKEND为console() -> None:
    content = DEV_SH.read_text(encoding="utf-8")
    assert ': "${MAIL_BACKEND:=console}"' in content, (
        "scripts/dev.sh 中未找到 'MAIL_BACKEND:=console' 的默认值设置"
    )
    # Variable must also appear on the export line
    for line in content.splitlines():
        if "export" in line and "MAIL_BACKEND" in line:
            return
    raise AssertionError("MAIL_BACKEND 未出现在 scripts/dev.sh 的 export 那一行")

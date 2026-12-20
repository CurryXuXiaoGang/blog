from __future__ import annotations

import shutil
import subprocess
from pathlib import Path

import pytest

# tests/unit/ -> tests/ -> apps/api/ -> apps/ -> <repo root>
REPO_ROOT = Path(__file__).resolve().parents[4]
SCRIPT = REPO_ROOT / "scripts" / "check-toolchain.sh"

TOOLCHAIN_CALL = "scripts/check-toolchain.sh"
OK_NODE = "v26.1.0"
OK_PNPM = "12.29.0"
OLD_NODE = "v16.15.0"
OLD_PNPM = "6.11.0"

# 检查脚本与 make 自己要用的系统命令。node、pnpm 故意不在其中：它们由各测试按情形伪造。
SYSTEM_TOOLS = ("env", "sed", "tr", "cut", "head", "dirname", "cat", "grep", "make")


def _hermetic_bin(tmp_path: Path) -> Path:
    """只含系统命令的 PATH 目录，保证宿主机上真实的 node、pnpm 不会漏进来。"""
    bin_dir = tmp_path / "bin"
    bin_dir.mkdir(parents=True)
    # 固定用 /bin/bash（macOS 上是 3.2），这样能暴露对新版 bash 特性的依赖。
    (bin_dir / "bash").symlink_to("/bin/bash")
    for tool in SYSTEM_TOOLS:
        found = shutil.which(tool)
        assert found is not None, f"测试需要系统命令 {tool}"
        (bin_dir / tool).symlink_to(found)
    return bin_dir


def _fake_tool(bin_dir: Path, name: str, version: str) -> None:
    path = bin_dir / name
    path.write_text(f'#!/bin/sh\necho "{version}"\n', encoding="utf-8")
    path.chmod(0o755)


def _toolchain(tmp_path: Path, *, node: str | None, pnpm: str | None) -> Path:
    bin_dir = _hermetic_bin(tmp_path)
    if node is not None:
        _fake_tool(bin_dir, "node", node)
    if pnpm is not None:
        _fake_tool(bin_dir, "pnpm", pnpm)
    return bin_dir


def _run(args: list[str], bin_dir: Path, cwd: Path = REPO_ROOT) -> subprocess.CompletedProcess[str]:
    env = {"PATH": str(bin_dir), "HOME": str(cwd), "LC_ALL": "C"}
    return subprocess.run(
        args, cwd=cwd, env=env, capture_output=True, text=True, timeout=60, check=False
    )


def _skeleton(tmp_path: Path, *, node_version: str, package_manager: str) -> Path:
    """复制检查脚本到一个只含两份“要求来源”文件的临时仓库，用来证明要求不是写死的。"""
    root = tmp_path / "skeleton"
    (root / "scripts").mkdir(parents=True)
    (root / "apps" / "web").mkdir(parents=True)
    shutil.copy(SCRIPT, root / "scripts" / "check-toolchain.sh")
    (root / ".node-version").write_text(node_version, encoding="utf-8")
    (root / "apps" / "web" / "package.json").write_text(
        f'{{\n  "name": "web",\n  "packageManager": "{package_manager}"\n}}\n', encoding="utf-8"
    )
    return root / "scripts" / "check-toolchain.sh"


def test_check_toolchain脚本__Node主版本低于要求时报错退出(tmp_path: Path) -> None:
    bin_dir = _toolchain(tmp_path / "t", node=OLD_NODE, pnpm=OK_PNPM)
    result = _run([str(SCRIPT)], bin_dir)
    assert result.returncode != 0
    for expected in ("Node", "26", OLD_NODE, ".node-version"):
        assert expected in result.stderr, f"报错里应出现 {expected!r}：{result.stderr!r}"


def test_check_toolchain脚本__pnpm主版本不符时报错退出(tmp_path: Path) -> None:
    bin_dir = _toolchain(tmp_path / "t", node=OK_NODE, pnpm=OLD_PNPM)
    result = _run([str(SCRIPT)], bin_dir)
    assert result.returncode != 0
    for expected in ("pnpm", "12", OLD_PNPM, "packageManager"):
        assert expected in result.stderr, f"报错里应出现 {expected!r}：{result.stderr!r}"


def test_check_toolchain脚本__pnpm主版本更高时同样报错退出(tmp_path: Path) -> None:
    """packageManager 钉的是 pnpm 12，不是“12 及以上”。"""
    bin_dir = _toolchain(tmp_path / "t", node=OK_NODE, pnpm="13.0.0")
    result = _run([str(SCRIPT)], bin_dir)
    assert result.returncode != 0
    assert "13.0.0" in result.stderr


def test_check_toolchain脚本__Node与pnpm都不符时一并报出(tmp_path: Path) -> None:
    bin_dir = _toolchain(tmp_path / "t", node=OLD_NODE, pnpm=OLD_PNPM)
    result = _run([str(SCRIPT)], bin_dir)
    assert result.returncode != 0
    for expected in (OLD_NODE, OLD_PNPM):
        assert expected in result.stderr, f"报错里应出现 {expected!r}：{result.stderr!r}"


@pytest.mark.parametrize("missing", ["node", "pnpm"])
def test_check_toolchain脚本__缺少命令时报错退出(tmp_path: Path, missing: str) -> None:
    bin_dir = _toolchain(
        tmp_path / "t",
        node=None if missing == "node" else OK_NODE,
        pnpm=None if missing == "pnpm" else OK_PNPM,
    )
    result = _run([str(SCRIPT)], bin_dir)
    assert result.returncode != 0
    assert "未找到" in result.stderr
    assert missing in result.stderr


def test_check_toolchain脚本__版本符合时静默通过(tmp_path: Path) -> None:
    bin_dir = _toolchain(tmp_path / "t", node=OK_NODE, pnpm=OK_PNPM)
    result = _run([str(SCRIPT)], bin_dir)
    assert (result.returncode, result.stdout, result.stderr) == (0, "", "")


def test_check_toolchain脚本__更高的Node主版本也通过(tmp_path: Path) -> None:
    """package.json 的 engines 是 >=26，不是 ==26。"""
    bin_dir = _toolchain(tmp_path / "t", node="v28.0.0", pnpm=OK_PNPM)
    result = _run([str(SCRIPT)], bin_dir)
    assert result.returncode == 0, result.stderr


def test_check_toolchain脚本__Node要求取自node_version文件(tmp_path: Path) -> None:
    script = _skeleton(tmp_path, node_version="18\n", package_manager="pnpm@12.29.0")
    ok = _run([str(script)], _toolchain(tmp_path / "ok", node="v18.2.0", pnpm=OK_PNPM))
    assert ok.returncode == 0, ok.stderr
    bad = _run([str(script)], _toolchain(tmp_path / "bad", node=OLD_NODE, pnpm=OK_PNPM))
    assert bad.returncode != 0
    assert "18" in bad.stderr


def test_check_toolchain脚本__pnpm要求取自packageManager字段(tmp_path: Path) -> None:
    script = _skeleton(tmp_path, node_version="26\n", package_manager="pnpm@9.1.0")
    ok = _run([str(script)], _toolchain(tmp_path / "ok", node=OK_NODE, pnpm="9.15.4"))
    assert ok.returncode == 0, ok.stderr
    bad = _run([str(script)], _toolchain(tmp_path / "bad", node=OK_NODE, pnpm=OK_PNPM))
    assert bad.returncode != 0
    assert "9" in bad.stderr


def test_check_toolchain脚本__要求来源文件读不出版本时报错而不是放行(tmp_path: Path) -> None:
    script = _skeleton(tmp_path, node_version="\n", package_manager="pnpm@12.29.0")
    result = _run([str(script)], _toolchain(tmp_path / "t", node=OK_NODE, pnpm=OK_PNPM))
    assert result.returncode != 0
    assert ".node-version" in result.stderr


@pytest.mark.parametrize(
    "target",
    ["check", "test", "typecheck", "lint", "build", "dev", "api-client", "api-contract", "e2e"],
)
def test_makefile__用到Node或pnpm的目标先做工具链检查(tmp_path: Path, target: str) -> None:
    result = _run(["make", "-n", target], _hermetic_bin(tmp_path))
    assert result.returncode == 0, result.stderr
    first_recipe = next(line for line in result.stdout.splitlines() if line.strip())
    assert first_recipe == TOOLCHAIN_CALL, (
        f"make {target} 的第一条命令应是工具链检查：{first_recipe!r}"
    )


def test_makefile__migrate只用uv所以不做Node检查(tmp_path: Path) -> None:
    result = _run(["make", "-n", "migrate"], _hermetic_bin(tmp_path))
    assert result.returncode == 0, result.stderr
    assert TOOLCHAIN_CALL not in result.stdout


def test_makefile__check整体只做一次工具链检查(tmp_path: Path) -> None:
    result = _run(["make", "-n", "check"], _hermetic_bin(tmp_path))
    assert result.returncode == 0, result.stderr
    calls = [line for line in result.stdout.splitlines() if line.strip() == TOOLCHAIN_CALL]
    assert len(calls) == 1, result.stdout


@pytest.mark.parametrize("target", ["check", "typecheck", "build", "e2e"])
def test_makefile__版本不对时在运行任何工具前失败(tmp_path: Path, target: str) -> None:
    bin_dir = _toolchain(tmp_path / "t", node=OLD_NODE, pnpm=OLD_PNPM)
    result = _run(["make", target], bin_dir)
    assert result.returncode != 0
    assert OLD_NODE in result.stderr
    # make 只来得及回显检查这一条命令，之后的 uv、pnpm、next build、e2e.sh 都没有被启动。
    assert result.stdout.strip() == TOOLCHAIN_CALL, result.stdout

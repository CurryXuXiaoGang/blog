"""Nothing run on a developer's machine may pick up their real AWS login (design D26)."""

from __future__ import annotations

import json
import os
import subprocess
import sys
from pathlib import Path

import pytest

from tests.unit.test_compose_consistency import _compose_text, _service_block

REPO_ROOT = Path(__file__).resolve().parents[4]

FAKE_ENV = {
    "AWS_ACCESS_KEY_ID": "local",
    "AWS_SECRET_ACCESS_KEY": "local",
    "AWS_CONFIG_FILE": "/nonexistent/aws-config",
    "AWS_SHARED_CREDENTIALS_FILE": "/nonexistent/aws-credentials",
    "AWS_EC2_METADATA_DISABLED": "true",
    # anything built without an explicit endpoint goes nowhere instead of to real AWS
    "AWS_ENDPOINT_URL_S3": "http://s3.invalid",
}
CLEARED = (
    "AWS_PROFILE",
    "AWS_DEFAULT_PROFILE",
    "AWS_SESSION_TOKEN",
    "AWS_SECURITY_TOKEN",
    "AWS_ENDPOINT_URL",
    "AWS_IGNORE_CONFIGURED_ENDPOINT_URLS",  # would switch AWS_ENDPOINT_URL_S3 off
)


def test_aws隔离__pytest进程只用假凭据() -> None:
    """Imported into a process that already carries a login: every value must be overwritten."""
    cleared = (*CLEARED, "MEDIA_BUCKET", "S3_ENDPOINT_URL")
    leaked = dict.fromkeys((*FAKE_ENV, *cleared), "from-the-developer")

    result = subprocess.run(
        [
            sys.executable,
            "-c",
            "import json, os, tests.conftest; print(json.dumps(dict(os.environ)))",
        ],
        cwd=REPO_ROOT / "apps" / "api",
        env={"PATH": "/usr/bin:/bin", **leaked},
        capture_output=True,
        text=True,
        timeout=30,
        check=True,
    )
    seen = json.loads(result.stdout)

    assert {name: seen.get(name) for name in FAKE_ENV} == FAKE_ENV
    assert [name for name in cleared if name in seen] == []
    assert not Path(seen["AWS_CONFIG_FILE"]).exists()
    assert not Path(seen["AWS_SHARED_CREDENTIALS_FILE"]).exists()


def test_aws隔离__pytest进程的sts也指向不存在的端点() -> None:
    """The delivery command asks STS who it is: that must not reach real AWS either."""
    assert os.environ.get("AWS_ENDPOINT_URL_STS") == "http://sts.invalid"

    result = subprocess.run(
        [
            sys.executable,
            "-c",
            "import os, tests.conftest; print(os.environ['AWS_ENDPOINT_URL_STS'])",
        ],
        cwd=REPO_ROOT / "apps" / "api",
        env={"PATH": "/usr/bin:/bin", "AWS_ENDPOINT_URL_STS": "from-the-developer"},
        capture_output=True,
        text=True,
        timeout=30,
        check=True,
    )

    assert result.stdout.strip() == "http://sts.invalid"


def _environment_seen_by(tmp_path: Path, script: str, tool: str) -> tuple[dict[str, str], str]:
    """Run a script whose first external `tool` call records its environment and then fails.

    PATH holds only the stand-in and the system directories, so nothing real is started.
    """
    bin_dir = tmp_path / "bin"
    bin_dir.mkdir()
    env_file, args_file = tmp_path / "env", tmp_path / "args"
    stand_in = bin_dir / tool
    stand_in.write_text(
        "#!/bin/sh\n"
        f'[ -e "{env_file}" ] || /usr/bin/env > "{env_file}"\n'
        f'echo "$@" >> "{args_file}"\n'
        "exit 1\n"
    )
    stand_in.chmod(0o755)
    # what a logged-in developer's shell might carry
    leaked = dict.fromkeys((*FAKE_ENV, *CLEARED, "S3_ENDPOINT_URL"), "from-the-developer")
    subprocess.run(
        ["/bin/bash", str(REPO_ROOT / "scripts" / script)],
        env={"PATH": f"{bin_dir}:/usr/bin:/bin", "HOME": str(tmp_path), **leaked},
        stdin=subprocess.DEVNULL,
        capture_output=True,
        timeout=30,
        check=False,
    )
    seen = dict(line.split("=", 1) for line in env_file.read_text().splitlines() if "=" in line)
    return seen, args_file.read_text()


@pytest.mark.parametrize(
    ("script", "tool"), [("dev.sh", "docker"), ("e2e.sh", "docker"), ("api-client.sh", "uv")]
)
def test_aws隔离__脚本在第一个外部命令前换掉开发者的凭据(
    tmp_path: Path, script: str, tool: str
) -> None:
    seen, _ = _environment_seen_by(tmp_path, script, tool)

    assert {name: seen.get(name) for name in FAKE_ENV} == FAKE_ENV
    assert [name for name in CLEARED if name in seen] == []


def test_本地存储__dev脚本启动s3并把api指向它(tmp_path: Path) -> None:
    seen, args = _environment_seen_by(tmp_path, "dev.sh", "docker")

    assert args.splitlines()[0] == "compose up -d --wait postgres s3"
    assert seen["S3_ENDPOINT_URL"] == "http://127.0.0.1:9100"
    assert seen["MEDIA_BUCKET"] == "curryxu-media-local"


def test_本地存储__e2e的s3端口与开发环境错开(tmp_path: Path) -> None:
    seen, _ = _environment_seen_by(tmp_path, "e2e.sh", "docker")

    assert seen["S3_PORT"] == "9200"


def test_本地存储__compose的api服务只用假凭据访问s3服务() -> None:
    api = _service_block(_compose_text(), "api")

    for name, value in FAKE_ENV.items():
        assert f'{name}: "{value}"' in api or f"{name}: {value}\n" in api, name
    assert not any(f"{name}:" in api for name in CLEARED)
    assert "S3_ENDPOINT_URL: http://s3:5000\n" in api
    assert "MEDIA_BUCKET: curryxu-media-local\n" in api


def test_本地存储__compose的s3服务固定版本只绑本机() -> None:
    s3 = _service_block(_compose_text(), "s3")

    assert "image: motoserver/moto:5.2.7\n" in s3
    assert '"127.0.0.1:${S3_PORT:-9100}:5000"' in s3
    assert "healthcheck:" in s3

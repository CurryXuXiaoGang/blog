"""Nothing run on a developer's machine may pick up their real AWS login (design D26)."""

from __future__ import annotations

import os
import subprocess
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
}
CLEARED = ("AWS_PROFILE", "AWS_DEFAULT_PROFILE", "AWS_SESSION_TOKEN", "AWS_SECURITY_TOKEN")


def test_aws隔离__pytest进程只用假凭据() -> None:
    assert {name: os.environ.get(name) for name in FAKE_ENV} == FAKE_ENV
    assert [name for name in CLEARED if name in os.environ] == []
    assert not Path(os.environ["AWS_CONFIG_FILE"]).exists()
    assert not Path(os.environ["AWS_SHARED_CREDENTIALS_FILE"]).exists()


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
    leaked = dict.fromkeys((*FAKE_ENV, *CLEARED), "from-the-developer")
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

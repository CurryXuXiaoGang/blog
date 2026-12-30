"""Deliver a folder as a draft (design D10), from the owner's machine or a robot's.

    uv run python -m scripts.agent_draft <folder> --profile <name> --expect-user <IAM user>

The folder is checked with the code the api checks the package with, so what passes here is what
passes there. Only the named login is used, and only after STS says it is that user of its account.
`--dry-run` stops after the local checks. Exit status: 0 saved or already there; 1 refused or
failed; 2 wrong arguments or identity; 3 no result in time.

What is printed names no bucket, account or request: a failure is told by its error code alone.
"""

from __future__ import annotations

import argparse
import io
import json
import os
import stat
import sys
import time
import uuid
import zipfile
from collections.abc import Callable, Sequence
from pathlib import Path
from typing import Any, NoReturn, TextIO

import boto3
from botocore.config import Config
from botocore.exceptions import BotoCoreError, ClientError, HTTPClientError
from botocore.exceptions import ConnectionError as BotoConnectionError

from app.content.inbox.package import (
    MAX_MANIFEST_BYTES,
    MAX_UNPACKED_BYTES,
    PackageRejected,
    read_package,
    unlisted_placeholders,
)
from app.content.inbox.processor import INBOX_PREFIX, RESULT_PREFIX

# where the site and its bucket are
_REGION = "ap-southeast-1"
_CLIENT_CONFIG = Config(
    connect_timeout=5,
    read_timeout=30,
    retries={"total_max_attempts": 2, "mode": "standard"},
)
_WAIT_SECONDS = 180
_POLL_SECONDS = 5
_MAX_FILES = 100
_MAX_RESULT_BYTES = 64 * 1024
# without ListBucket, S3 answers AccessDenied for a result that is not there yet
_NOT_THERE = frozenset({"NoSuchKey", "AccessDenied"})
_LABELS = {"saved": "已保存", "exists": "已存在", "rejected": "拒绝", "failed": "失败"}
_MANIFEST = "manifest.json"

_OK, _REFUSED, _USAGE, _NO_RESULT = 0, 1, 2, 3


class _Stop(Exception):
    """Ends the command with a status and what to say about it."""

    def __init__(self, status: int, message: str) -> None:
        super().__init__(message)
        self.status = status
        self.message = message


class _Parser(argparse.ArgumentParser):
    out: TextIO

    def error(self, message: str) -> NoReturn:
        raise _Stop(_USAGE, f"参数错误：{message}")

    def print_help(self, file: Any = None) -> None:
        super().print_help(file or self.out)


def main(
    argv: Sequence[str],
    *,
    session_factory: Callable[[str], Any],
    sleep: Callable[[float], None] = time.sleep,
    monotonic: Callable[[], float] = time.monotonic,
    out: TextIO,
) -> int:
    try:
        args = _arguments(argv, out)
        package = _pack(Path(args.folder), replace=args.replace)
        _check(package, out)
        if args.dry_run:
            out.write("试跑通过：只做了本地检查，没有访问 AWS。\n")
            return _OK
        s3, account = _sign_in(session_factory, args.profile, args.expect_user)
        return _deliver(s3, account, package, sleep=sleep, monotonic=monotonic, out=out)
    except _Stop as stop:
        out.write(f"{stop.message}\n")
        return stop.status
    # argparse ends this way after --help
    except SystemExit as done:
        return int(done.code or 0)
    # the last resort: neither a traceback nor the text of an error, which may name the request
    except Exception as error:
        out.write(f"出错：{_code(error)}\n")
        return _REFUSED


def _arguments(argv: Sequence[str], out: TextIO) -> argparse.Namespace:
    parser = _Parser(prog="agent_draft", description="把一个文件夹投递成博客草稿")
    parser.out = out
    parser.add_argument("folder", help="放 manifest.json、body.md 和图片的文件夹")
    parser.add_argument("--profile", help="AWS 登录配置名，可以是 default")
    parser.add_argument("--expect-user", help="这个登录应当是哪个 IAM 用户")
    parser.add_argument("--replace", action="store_true", help="换掉没人改过的代存草稿")
    parser.add_argument("--dry-run", action="store_true", help="只做本地检查，不访问 AWS")
    args = parser.parse_args(argv)
    # empty is as good as absent: boto3 would look for a login wherever it can
    if not args.dry_run and not (args.profile and args.expect_user):
        raise _Stop(_USAGE, "参数错误：要写明 --profile 和 --expect-user")
    return args


def _pack(folder: Path, *, replace: bool) -> bytes:
    """The folder's plain files as a zip. Sizes are looked at before anything is read."""
    if not folder.is_dir():
        raise _Stop(_USAGE, f"没有这个文件夹：{str(folder)!r}")
    files: list[tuple[str, Path]] = []
    total = 0
    for path in sorted(folder.iterdir()):
        if path.name.startswith("."):
            continue
        found = path.lstat()
        if not stat.S_ISREG(found.st_mode):
            kind = (
                "符号链接"
                if stat.S_ISLNK(found.st_mode)
                else "子目录"
                if stat.S_ISDIR(found.st_mode)
                else "特殊文件"
            )
            raise _Stop(_REFUSED, f"文件夹里只能放普通文件，{path.name!r} 是{kind}")
        files.append((path.name, path))
        total += found.st_size
        if len(files) > _MAX_FILES:
            raise _Stop(_REFUSED, "文件夹里的文件太多")
        if total > MAX_UNPACKED_BYTES:
            raise _Stop(_REFUSED, "文件夹里的文件合计超过 30 MB")

    packed = io.BytesIO()
    room = MAX_UNPACKED_BYTES
    with zipfile.ZipFile(packed, "w", zipfile.ZIP_DEFLATED) as archive:
        for name, path in files:
            data = _read(path, room + 1)
            # it may have grown since it was looked at
            if len(data) > room:
                raise _Stop(_REFUSED, "文件夹里的文件合计超过 30 MB")
            room -= len(data)
            if replace and name == _MANIFEST:
                data = _replacing(data)
            archive.writestr(name, data)
    return packed.getvalue()


def _read(path: Path, limit: int) -> bytes:
    # a link put in the file's place since it was looked at is not followed
    with os.fdopen(os.open(path, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK), "rb") as file:
        return file.read(limit)


def _replacing(data: bytes) -> bytes:
    """The manifest with `replace` set; one that cannot be read is left for the check to report."""
    if len(data) > MAX_MANIFEST_BYTES:
        return data
    try:
        manifest = json.loads(data.decode("utf-8-sig"))
    except ValueError, RecursionError:
        return data
    if not isinstance(manifest, dict):
        return data
    return json.dumps(manifest | {"replace": True}, separators=(",", ":")).encode()


def _check(package: bytes, out: TextIO) -> None:
    try:
        read = read_package(package)
    except PackageRejected as refused:
        lines = [f"{error['field']}：{error['message']}" for error in refused.errors]
        raise _Stop(_REFUSED, "\n".join(["投递包不符合要求：", *lines])) from None
    for name in unlisted_placeholders(read):
        out.write(f"提醒：正文里的 {{{{{name}}}}} 没有在清单里列出，会原样保留。\n")


def _sign_in(
    session_factory: Callable[[str], Any], profile: str, expected_user: str
) -> tuple[Any, str]:
    """The S3 client and the account of the login, once it is that user and nobody else."""
    try:
        session = session_factory(profile)
        sts = session.client("sts", region_name=_REGION, config=_CLIENT_CONFIG)
        identity = sts.get_caller_identity()
    except (BotoConnectionError, HTTPClientError) as error:
        raise _Stop(_REFUSED, f"核对身份时连不上：{_code(error)}。没有上传任何内容。") from None
    except (BotoCoreError, ClientError) as error:
        message = f"登录配置 {profile!r} 用不了：{_code(error)}。没有上传任何内容。"
        raise _Stop(_USAGE, message) from None
    account = identity["Account"]
    if identity["Arn"] != f"arn:aws:iam::{account}:user/{expected_user}":
        message = f"身份不符：这个登录不是 IAM 用户 {expected_user!r}。没有上传任何内容。"
        raise _Stop(_USAGE, message)
    return session.client("s3", region_name=_REGION, config=_CLIENT_CONFIG), account


def _deliver(
    s3: Any,
    account: str,
    package: bytes,
    *,
    sleep: Callable[[float], None],
    monotonic: Callable[[], float],
    out: TextIO,
) -> int:
    # both requests refuse a bucket of that name that is someone else's
    owned = {"Bucket": f"curryxu-blog-media-{account}-{_REGION}", "ExpectedBucketOwner": account}
    name = uuid.uuid4().hex
    try:
        s3.put_object(Key=f"{INBOX_PREFIX}{name}.zip", Body=package, **owned)
    except (BotoCoreError, ClientError) as error:
        raise _Stop(_REFUSED, f"上传失败：{_code(error)}") from None
    out.write("已上传，等处理结果。\n")
    out.flush()

    deadline = monotonic() + _WAIT_SECONDS
    while True:
        try:
            body = s3.get_object(Key=f"{RESULT_PREFIX}{name}.json", **owned)["Body"]
            data = body.read(_MAX_RESULT_BYTES + 1)
            break
        except ClientError as error:
            if _code(error) not in _NOT_THERE:
                raise _Stop(_REFUSED, f"已上传，但读结果失败：{_code(error)}") from None
        except BotoCoreError as error:
            raise _Stop(_REFUSED, f"已上传，但读结果失败：{_code(error)}") from None
        if monotonic() >= deadline:
            raise _Stop(_NO_RESULT, f"还没处理：已上传，{_WAIT_SECONDS} 秒内没有等到结果。")
        sleep(_POLL_SECONDS)
    return _report(data, out)


def _report(data: bytes, out: TextIO) -> int:
    unreadable = _Stop(_REFUSED, "已上传，但结果读不懂。")
    if len(data) > _MAX_RESULT_BYTES:
        raise unreadable
    try:
        result = json.loads(data.decode())
        status, message = result["status"], result["message"]
        label = _LABELS[status]
        errors = [f"{error['field']}：{error['message']}" for error in result.get("errors", [])]
    except ValueError, RecursionError, KeyError, TypeError:
        raise unreadable from None
    out.write(f"{label}\n" if message == label else f"{label}：{message}\n")
    for line in errors:
        out.write(f"{line}\n")
    if edit_url := result.get("editUrl"):
        out.write(f"编辑地址：{edit_url}\n")
    return _OK if status in ("saved", "exists") else _REFUSED


def _code(error: Exception) -> str:
    if isinstance(error, ClientError):
        return str(error.response.get("Error", {}).get("Code", "")) or type(error).__name__
    return type(error).__name__


def _named_session(profile: str) -> Any:
    # with a profile named, boto3 does not take keys from the environment
    return boto3.session.Session(profile_name=profile)


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:], session_factory=_named_session, out=sys.stdout))

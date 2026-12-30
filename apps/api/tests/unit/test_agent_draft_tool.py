"""The one command a robot delivers a draft with (design D10). S3, STS and IAM are moto's."""

from __future__ import annotations

import io
import json
import os
import re
import ssl
import subprocess
import sys
import zipfile
from collections.abc import Callable, Iterator
from pathlib import Path
from typing import Any

import boto3
import pytest
from botocore.exceptions import (
    ConnectionClosedError,
    EndpointConnectionError,
    ReadTimeoutError,
)
from moto import mock_aws
from moto.core.models import DEFAULT_ACCOUNT_ID

from app.content.inbox.processor import _result
from app.content.inbox.service import Outcome
from scripts import agent_draft
from tests import image_samples

API_ROOT = Path(__file__).resolve().parents[2]
ACCOUNT = DEFAULT_ACCOUNT_ID
BUCKET = f"curryxu-blog-media-{ACCOUNT}-ap-southeast-1"
USER = "robot"
SITE = "https://blog.example.test"


def folder_of(
    tmp_path: Path,
    *,
    body: str = "开头\n\n![示意图]({{home}})\n",
    files: dict[str, bytes] | None = None,
    manifest: dict[str, Any] | bytes | None = None,
) -> Path:
    files = {"home-zh.png": image_samples.png(16, 8)} if files is None else files
    if manifest is None:
        manifest = {
            "version": 1,
            "slug": "hello",
            "title": "你好",
            "summary": "一句话",
            "images": {"home": "home-zh.png"},
        }
    if not isinstance(manifest, bytes):
        manifest = json.dumps(manifest).encode()
    folder = tmp_path / "draft"
    folder.mkdir()
    for name, data in {"manifest.json": manifest, "body.md": body.encode(), **files}.items():
        (folder / name).write_bytes(data)
    return folder


class Aws:
    """moto's account, seen by its administrator, and the sessions the command is given."""

    def __init__(self) -> None:
        self.admin = boto3.session.Session(region_name="ap-southeast-1")
        self.s3 = self.admin.client("s3")
        self.s3.create_bucket(
            Bucket=BUCKET,
            CreateBucketConfiguration={"LocationConstraint": "ap-southeast-1"},
        )
        iam = self.admin.client("iam")
        iam.create_user(UserName=USER)
        key = iam.create_access_key(UserName=USER)["AccessKey"]
        self.credentials: dict[str, str] = {
            "aws_access_key_id": key["AccessKeyId"],
            "aws_secret_access_key": key["SecretAccessKey"],
        }
        self.profiles: list[str] = []
        self.calls: list[tuple[str, dict[str, Any]]] = []
        self.client_configs: dict[str, Any] = {}

    def session(self, profile: str) -> Any:
        self.profiles.append(profile)
        session = boto3.session.Session(**self.credentials)

        def record(params: dict[str, Any], model: Any, **_: Any) -> None:
            self.calls.append((model.name, dict(params)))

        session.events.register("before-parameter-build", record)
        make = session.client

        def client(service: str, **kwargs: Any) -> Any:
            self.client_configs[service] = kwargs.get("config")
            return make(service, **kwargs)

        session.client = client
        return session

    def objects(self) -> list[str]:
        return [
            entry["Key"] for entry in self.s3.list_objects_v2(Bucket=BUCKET).get("Contents", [])
        ]

    def package(self) -> zipfile.ZipFile:
        [key] = [key for key in self.objects() if key.startswith("inbox/")]
        data = self.s3.get_object(Bucket=BUCKET, Key=key)["Body"].read()
        return zipfile.ZipFile(io.BytesIO(data))

    def answer(self, outcome: Outcome | bytes) -> Callable[[], None]:
        """What the api does with the package, once it is there."""

        def write() -> None:
            for key in self.objects():
                if key.startswith("inbox/"):
                    result = key.removeprefix("inbox/").removesuffix(".zip")
                    self.s3.put_object(
                        Bucket=BUCKET,
                        Key=f"inbox-results/{result}.json",
                        Body=outcome if isinstance(outcome, bytes) else _result(outcome, SITE),
                    )

        return write


class Clock:
    """Time passes only when the command sleeps."""

    def __init__(self, on_sleep: Callable[[], None] | None = None) -> None:
        self.now = 1000.0
        self.sleeps: list[float] = []
        self._on_sleep = on_sleep

    def monotonic(self) -> float:
        return self.now

    def sleep(self, seconds: float) -> None:
        self.sleeps.append(seconds)
        self.now += seconds
        if self._on_sleep:
            self._on_sleep()


@pytest.fixture
def aws() -> Iterator[Aws]:
    # the endpoint that keeps STS away from AWS also hides it from moto: removed inside only
    with mock_aws(), pytest.MonkeyPatch.context() as patch:
        patch.delenv("AWS_ENDPOINT_URL_STS")
        yield Aws()


def run(
    aws: Aws | None,
    folder: Path,
    *extra: str,
    login: tuple[str, ...] = ("--profile", "default", "--expect-user", USER),
    clock: Clock | None = None,
    session_factory: Callable[[str], Any] | None = None,
) -> tuple[int, str]:
    out = io.StringIO()
    clock = clock or Clock()
    if session_factory is None:
        session_factory = aws.session if aws else _no_session
    code = agent_draft.main(
        [str(folder), *login, *extra],
        session_factory=session_factory,
        sleep=clock.sleep,
        monotonic=clock.monotonic,
        out=out,
    )
    return code, out.getvalue()


def _no_session(profile: str) -> Any:
    raise AssertionError("no AWS session may be asked for")


def test_投递工具_没有替身时什么也连不到(tmp_path: Path) -> None:
    """No mock: the endpoints of the test environment lead nowhere, and it fails cleanly."""
    assert os.environ["AWS_ENDPOINT_URL_STS"] == "http://sts.invalid"
    assert os.environ["AWS_ENDPOINT_URL_S3"] == "http://s3.invalid"
    sent: list[str] = []

    def session(profile: str) -> Any:
        made = boto3.session.Session()

        def record(request: Any, **_: Any) -> None:
            sent.append(request.url)

        made.events.register("before-send", record)
        return made

    code, out = run(None, folder_of(tmp_path), session_factory=session)

    assert code == 1
    assert "EndpointConnectionError" in out and "Traceback" not in out
    assert sent and all(url.startswith("http://sts.invalid") for url in sent)


def _command(folder: Path, *extra: str) -> subprocess.CompletedProcess[str]:
    """As it is really run, with no setting of the app's and no login to find."""
    env = {name: value for name, value in os.environ.items() if name.startswith("AWS_")}
    return subprocess.run(
        [sys.executable, "-m", "scripts.agent_draft", str(folder), *extra],
        cwd=API_ROOT,
        env={"PATH": "/usr/bin:/bin", **env},
        capture_output=True,
        text=True,
        timeout=60,
        check=False,
    )


def test_投递工具_试跑不需要应用配置(tmp_path: Path) -> None:
    done = _command(folder_of(tmp_path), "--dry-run")

    assert (done.returncode, done.stderr) == (0, "")
    assert "试跑通过" in done.stdout


def test_投递工具_没有这个登录配置(tmp_path: Path) -> None:
    done = _command(folder_of(tmp_path), "--profile", "nobody", "--expect-user", USER)

    assert (done.returncode, done.stderr) == (2, "")
    assert "nobody" in done.stdout and "ProfileNotFound" in done.stdout


@pytest.mark.parametrize(
    "login",
    [
        (),
        ("--expect-user", USER),
        ("--profile", "default"),
        # an empty name would make boto3 look for a login wherever it can
        ("--profile", "", "--expect-user", USER),
        ("--profile", "default", "--expect-user", ""),
    ],
)
def test_投递工具_未给配置(tmp_path: Path, login: tuple[str, ...]) -> None:
    code, out = run(None, folder_of(tmp_path), login=login)

    assert code == 2
    assert "--profile" in out


def test_投递工具_参数错误(tmp_path: Path) -> None:
    code, out = run(None, folder_of(tmp_path), "--nonsense")

    assert code == 2
    assert "--nonsense" in out


def test_投递工具_default配置可用(aws: Aws, tmp_path: Path) -> None:
    clock = Clock(aws.answer(Outcome("saved", "已保存", None)))

    code, _ = run(aws, folder_of(tmp_path), clock=clock)

    assert code == 0
    assert aws.profiles == ["default"]


def test_投递工具_身份不符(aws: Aws, tmp_path: Path) -> None:
    code, out = run(
        aws, folder_of(tmp_path), login=("--profile", "default", "--expect-user", "someone-else")
    )

    assert code == 2
    assert "身份不符" in out and ACCOUNT not in out
    assert aws.objects() == []
    assert [name for name, _ in aws.calls] == ["GetCallerIdentity"]


def test_投递工具_角色身份拒绝(aws: Aws, tmp_path: Path) -> None:
    role = aws.admin.client("iam").create_role(RoleName=USER, AssumeRolePolicyDocument="{}")
    temporary = aws.admin.client("sts").assume_role(
        RoleArn=role["Role"]["Arn"], RoleSessionName=USER
    )["Credentials"]
    aws.credentials = {
        "aws_access_key_id": temporary["AccessKeyId"],
        "aws_secret_access_key": temporary["SecretAccessKey"],
        "aws_session_token": temporary["SessionToken"],
    }

    code, out = run(aws, folder_of(tmp_path))

    assert code == 2
    assert "身份不符" in out
    assert aws.objects() == []


def test_投递工具_放与读都限定桶所有者(aws: Aws, tmp_path: Path) -> None:
    clock = Clock(aws.answer(Outcome("saved", "已保存", None)))

    code, _ = run(aws, folder_of(tmp_path), clock=clock)

    assert code == 0
    owners = [
        (name, params.get("ExpectedBucketOwner"), params["Bucket"])
        for name, params in aws.calls
        if name != "GetCallerIdentity"
    ]
    assert [name for name, _, _ in owners] == ["PutObject", "GetObject", "GetObject"]
    assert {(owner, bucket) for _, owner, bucket in owners} == {(ACCOUNT, BUCKET)}


def test_投递工具_客户端设了超时(aws: Aws, tmp_path: Path) -> None:
    run(aws, folder_of(tmp_path), clock=Clock(aws.answer(Outcome("saved", "已保存", None))))

    assert set(aws.client_configs) == {"sts", "s3"}
    for config in aws.client_configs.values():
        assert 0 < config.connect_timeout <= 10
        assert 0 < config.read_timeout <= 60


@pytest.mark.parametrize("replace", [True, False])
def test_投递工具_replace写进清单(aws: Aws, tmp_path: Path, replace: bool) -> None:
    folder = folder_of(tmp_path)
    before = (folder / "manifest.json").read_bytes()

    run(aws, folder, *(["--replace"] if replace else []))

    manifest = json.loads(aws.package().read("manifest.json"))
    assert manifest.get("replace", False) is replace
    assert manifest["title"] == "你好"
    assert (folder / "manifest.json").read_bytes() == before


def test_投递工具_replace时清单读不成由检查报错(tmp_path: Path) -> None:
    code, out = run(None, folder_of(tmp_path, manifest=b"{not json"), "--replace", "--dry-run")

    assert code == 1
    assert "manifest.json 不是 UTF-8 的 JSON" in out


@pytest.mark.parametrize("dry_run", [True, False])
def test_投递包_没列出的占位名只提醒(aws: Aws, tmp_path: Path, dry_run: bool) -> None:
    folder = folder_of(tmp_path, body="![图]({{home}}) {{name}}\n")
    clock = Clock(aws.answer(Outcome("saved", "已保存", None)))

    code, out = run(aws, folder, *(["--dry-run"] if dry_run else []), clock=clock)

    assert code == 0
    assert "提醒" in out and "{{name}}" in out


def test_投递工具_试跑超宽图(tmp_path: Path) -> None:
    folder = folder_of(tmp_path, files={"home-zh.png": image_samples.png(1700, 10)})

    code, out = run(None, folder, "--dry-run")

    assert code == 1
    assert "images/home-zh.png" in out and "1700×10" in out


def test_投递工具_试跑不建任何会话(tmp_path: Path) -> None:
    code, out = run(None, folder_of(tmp_path), "--dry-run", login=())

    assert code == 0
    assert "试跑通过" in out


def test_投递工具_忽略点文件(tmp_path: Path) -> None:
    folder = folder_of(tmp_path)
    (folder / ".DS_Store").write_bytes(b"\0")
    (folder / ".git").mkdir()

    code, _ = run(None, folder, "--dry-run")

    assert code == 0


def test_投递工具_拒绝符号链接(tmp_path: Path) -> None:
    folder = folder_of(tmp_path, files={})
    outside = tmp_path / "outside.png"
    outside.write_bytes(image_samples.png(16, 8))
    (folder / "home-zh.png").symlink_to(outside)

    code, out = run(None, folder, "--dry-run")

    assert code == 1
    assert "home-zh.png" in out and "符号链接" in out


def test_投递工具_拒绝子目录(tmp_path: Path) -> None:
    folder = folder_of(tmp_path)
    (folder / "more").mkdir()

    code, out = run(None, folder, "--dry-run")

    assert code == 1
    assert "more" in out and "子目录" in out


def test_投递工具_超大文件不读进内存(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    folder = folder_of(tmp_path)
    with (folder / "huge.bin").open("wb") as huge:
        huge.truncate(2 * 1024**3)  # sparse: no disk is used

    def no_open(*_: Any, **__: Any) -> Any:
        raise AssertionError("nothing may be read")

    monkeypatch.setattr(os, "open", no_open)

    code, out = run(None, folder, "--dry-run")

    assert code == 1
    assert "30 MB" in out


def test_投递工具_文件太多(tmp_path: Path) -> None:
    folder = folder_of(tmp_path, files={f"{n}.png": b"x" for n in range(101)})

    code, out = run(None, folder, "--dry-run")

    assert code == 1
    assert "太多" in out


@pytest.mark.parametrize("make", [False, True])
def test_投递工具_没有这个文件夹(tmp_path: Path, make: bool) -> None:
    """Missing, or a file where the folder should be."""
    folder = tmp_path / "nothing"
    if make:
        folder.write_bytes(b"")

    code, out = run(None, folder, "--dry-run")

    assert code == 2
    assert "文件夹" in out


@pytest.mark.parametrize(("status", "label"), [("saved", "已保存"), ("exists", "已存在")])
def test_投递方得到结果_成功(aws: Aws, tmp_path: Path, status: Any, label: str) -> None:
    post = "0f8fad5b-d9cb-469f-a165-70867728950e"
    clock = Clock(aws.answer(Outcome(status, label, post)))  # type: ignore[arg-type]

    code, out = run(aws, folder_of(tmp_path), clock=clock)

    assert code == 0
    assert label in out and f"{SITE}/write/edit?id={post}" in out
    [key] = [key for key in aws.objects() if key.startswith("inbox/")]
    assert re.fullmatch(r"inbox/[0-9a-f]{32}\.zip", key)
    assert clock.sleeps == [5]
    assert BUCKET not in out and ACCOUNT not in out


def test_投递方得到结果_逐张拒绝(aws: Aws, tmp_path: Path) -> None:
    errors = [
        {"field": f"images/{name}", "code": "too_large_dimensions", "message": "尺寸超出限制"}
        for name in ("a.png", "b.png")
    ]
    clock = Clock(aws.answer(Outcome("rejected", "尺寸超出限制", errors=errors)))

    code, out = run(aws, folder_of(tmp_path), clock=clock)

    assert code == 1
    lines = out.splitlines()
    assert any("a.png" in line and "尺寸超出限制" in line for line in lines)
    assert any("b.png" in line and "尺寸超出限制" in line for line in lines)


@pytest.mark.parametrize(
    ("outcome", "text"),
    [
        (Outcome("rejected", "地址已被使用"), "拒绝：地址已被使用"),
        (Outcome("failed", "处理投递包时出错"), "失败：处理投递包时出错"),
    ],
)
def test_投递方得到结果_没有逐条说明的拒绝与失败(
    aws: Aws, tmp_path: Path, outcome: Outcome, text: str
) -> None:
    code, out = run(aws, folder_of(tmp_path), clock=Clock(aws.answer(outcome)))

    assert code == 1
    assert text in out


@pytest.mark.parametrize(
    "result",
    [b"{not json", b"\xff", b"[]", b'{"status": "other"}', b'{"status": []}', b" " * 70_000],
)
def test_投递方得到结果_结果读不懂(aws: Aws, tmp_path: Path, result: bytes) -> None:
    code, out = run(aws, folder_of(tmp_path), clock=Clock(aws.answer(result)))

    assert code == 1
    assert "结果读不懂" in out and "Traceback" not in out


def test_投递方得到结果_等不到(aws: Aws, tmp_path: Path) -> None:
    clock = Clock()

    code, out = run(aws, folder_of(tmp_path), clock=clock)

    assert code == 3
    assert "还没处理" in out
    assert clock.sleeps == [5] * 36


def test_投递方得到结果_拒绝访问当作还没到(aws: Aws, tmp_path: Path) -> None:
    """Without ListBucket, S3 says AccessDenied for a result that is not there yet."""

    def denied(profile: str) -> Any:
        session = aws.session(profile)

        def refuse(**_: Any) -> Any:
            return _answer_with(403, "AccessDenied")

        session.events.register("before-send.s3.GetObject", refuse)
        return session

    code, out = run(aws, folder_of(tmp_path), session_factory=denied)

    assert code == 3
    assert "还没处理" in out


def _answer_with(status: int, code: str) -> Any:
    from botocore.awsrequest import AWSResponse

    class Raw:
        def stream(self) -> Iterator[bytes]:
            yield f"<Error><Code>{code}</Code><Message>secret detail</Message></Error>".encode()

    return AWSResponse("http://s3.invalid/secret-url", status, {}, Raw())


@pytest.mark.parametrize("operation", ["PutObject", "GetObject"])
def test_投递工具_网络错误只给代码(aws: Aws, tmp_path: Path, operation: str) -> None:
    def broken(profile: str) -> Any:
        session = aws.session(profile)

        def cut(**_: Any) -> Any:
            raise EndpointConnectionError(endpoint_url="http://s3.invalid/secret-url")

        session.events.register(f"before-send.s3.{operation}", cut)
        return session

    code, out = run(aws, folder_of(tmp_path), session_factory=broken)

    assert code == 1
    assert "EndpointConnectionError" in out
    assert "Traceback" not in out and "secret" not in out and BUCKET not in out


def test_投递工具_服务端错误只给代码(aws: Aws, tmp_path: Path) -> None:
    def broken(profile: str) -> Any:
        session = aws.session(profile)
        session.events.register(
            "before-send.s3.PutObject", lambda **_: _answer_with(403, "AccessDenied")
        )
        return session

    code, out = run(aws, folder_of(tmp_path), session_factory=broken)

    assert code == 1
    assert "AccessDenied" in out
    assert "secret" not in out and BUCKET not in out


def _on(aws: Aws, operation: str, happen: Callable[[], Any]) -> Callable[[str], Any]:
    """Sessions whose `operation` on S3 does `happen` instead of being sent."""

    def session(profile: str) -> Any:
        made = aws.session(profile)
        made.events.register(f"before-send.s3.{operation}", lambda **_: happen())
        return made

    return session


def _raise(error: Exception) -> Any:
    raise error


_RERUN = "直接重跑同一条命令，同样的内容不会多出一篇。"


def test_投递工具_下一步_上传被拒绝(aws: Aws, tmp_path: Path) -> None:
    session = _on(aws, "PutObject", lambda: _answer_with(403, "AccessDenied"))

    code, out = run(aws, folder_of(tmp_path), session_factory=session)

    assert code == 1
    assert out == (
        "没有传上去（AccessDenied）。"
        "请作者确认部署配置里的 AGENT_UPLOADER_USER 填了这个 IAM 用户名，"
        "并且运行过 deploy/deploy.sh infra，然后重跑。\n"
    )


@pytest.mark.parametrize(
    ("happen", "code_shown"),
    [
        (lambda: _answer_with(500, "InternalError"), "InternalError"),
        (lambda: _answer_with(503, "SlowDown"), "SlowDown"),
        (lambda: _raise(ReadTimeoutError(endpoint_url="http://s3.invalid")), "ReadTimeoutError"),
        (
            lambda: _raise(ConnectionClosedError(endpoint_url="http://s3.invalid")),
            "ConnectionClosedError",
        ),
        # botocore does not wrap everything the connection underneath can raise
        (lambda: _raise(ssl.SSLError("secret detail")), "SSLError"),
    ],
    ids=["500", "503", "超时", "断开", "未包装的错误"],
)
def test_投递工具_下一步_可能已经传上去(
    aws: Aws, tmp_path: Path, happen: Callable[[], Any], code_shown: str
) -> None:
    session = _on(aws, "PutObject", happen)

    code, out = run(aws, folder_of(tmp_path), session_factory=session)

    assert code == 1
    assert out == f"上传出错（{code_shown}），包可能已经传上去了。{_RERUN}\n"


def test_投递工具_下一步_别的4xx(aws: Aws, tmp_path: Path) -> None:
    session = _on(aws, "PutObject", lambda: _answer_with(400, "InvalidRequest"))

    code, out = run(aws, folder_of(tmp_path), session_factory=session)

    assert code == 1
    assert out == "没有传上去（InvalidRequest）。重跑一次；一直这样，把这个错误代码交给作者。\n"


@pytest.mark.parametrize(
    ("happen", "code_shown"),
    [
        (lambda: _answer_with(500, "InternalError"), "InternalError"),
        (lambda: _raise(ssl.SSLError("secret detail")), "SSLError"),
    ],
    ids=["500", "未包装的错误"],
)
def test_投递工具_下一步_读结果出错(
    aws: Aws, tmp_path: Path, happen: Callable[[], Any], code_shown: str
) -> None:
    session = _on(aws, "GetObject", happen)

    code, out = run(aws, folder_of(tmp_path), session_factory=session)

    assert code == 1
    assert out == (
        f"已上传，等处理结果。\n已上传，但读结果出错（{code_shown}）。"
        "过几分钟重跑同一条命令看结果，不会多出一篇。\n"
    )


def _key_sent(aws: Aws) -> str:
    [key] = [key for key in aws.objects() if key.startswith("inbox/")]
    return key


def test_投递工具_下一步_等不到(aws: Aws, tmp_path: Path) -> None:
    code, out = run(aws, folder_of(tmp_path))

    assert code == 3
    assert out == (
        "已上传，等处理结果。\n还没处理：已上传，180 秒内没有等到结果。"
        "包最多留 7 天，博客可能稍后才处理。过几分钟重跑同一条命令；"
        f"一直这样，请作者看 api 的日志（包 {_key_sent(aws)}）。\n"
    )


def test_投递工具_下一步_博客处理出错(aws: Aws, tmp_path: Path) -> None:
    clock = Clock(aws.answer(Outcome("failed", "处理投递包时出错")))

    code, out = run(aws, folder_of(tmp_path), clock=clock)

    assert code == 1
    assert out == (
        "已上传，等处理结果。\n失败：处理投递包时出错\n草稿是否存了不能确定。"
        "重跑一次同一条命令，同样的内容不会多出一篇；"
        f"还是这样，请作者看 api 的日志（包 {_key_sent(aws)}）。\n"
    )


def test_投递工具_下一步_结果读不懂(aws: Aws, tmp_path: Path) -> None:
    code, out = run(aws, folder_of(tmp_path), clock=Clock(aws.answer(b"[]")))

    assert code == 1
    assert out == (
        "已上传，等处理结果。\n已上传，但结果读不懂。过几分钟重跑同一条命令看结果，不会多出一篇。\n"
    )


def test_投递方得到结果_一条原因只印一遍(aws: Aws, tmp_path: Path) -> None:
    errors = [{"field": "slug", "code": "slug_taken", "message": "这个地址已被使用"}]
    clock = Clock(aws.answer(Outcome("rejected", "这个地址已被使用", errors=errors)))

    code, out = run(aws, folder_of(tmp_path), clock=clock)

    assert code == 1
    assert out == "已上传，等处理结果。\n拒绝：slug：这个地址已被使用\n"


def _in_turn(*answers: Callable[[], Any]) -> Callable[[], Any]:
    """The first answer for the first attempt, the next for the retry."""
    left = list(answers)
    return lambda: left.pop(0)()


@pytest.mark.parametrize(
    ("code_shown", "status", "grant_hint"),
    [
        (
            "AccessDenied",
            403,
            "一直被拒绝，请作者确认部署配置里的 AGENT_UPLOADER_USER 填了这个 IAM 用户名，"
            "并且运行过 deploy/deploy.sh infra。",
        ),
        ("InvalidRequest", 400, ""),
    ],
)
def test_投递工具_下一步_重试后被拒绝也可能已经传上去(
    aws: Aws, tmp_path: Path, code_shown: str, status: int, grant_hint: str
) -> None:
    """The first attempt may have stored the package before it answered 500."""
    happen = _in_turn(
        lambda: _answer_with(500, "InternalError"), lambda: _answer_with(status, code_shown)
    )

    code, out = run(aws, folder_of(tmp_path), session_factory=_on(aws, "PutObject", happen))

    assert code == 1
    assert out == f"上传出错（{code_shown}），包可能已经传上去了。{_RERUN}{grant_hint}\n"


@pytest.mark.parametrize("error", [ssl.SSLError("secret detail"), PermissionError("secret detail")])
def test_投递工具_下一步_上传前的意外错误(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, error: Exception
) -> None:
    monkeypatch.setattr(agent_draft, "_pack", lambda *_, **__: _raise(error))

    code, out = run(None, folder_of(tmp_path))

    assert code == 1
    assert out == f"出错：{type(error).__name__}。没有上传任何内容。\n"


def test_投递工具_下一步_上传后的意外错误(aws: Aws, tmp_path: Path) -> None:
    def fail() -> None:
        raise ValueError("secret detail")

    code, out = run(aws, folder_of(tmp_path), clock=Clock(fail))

    assert code == 1
    assert out == (
        "已上传，等处理结果。\n出错：ValueError。包已经传上去了"
        f"（包 {_key_sent(aws)}）。过几分钟重跑同一条命令看结果，不会多出一篇。\n"
    )


@pytest.mark.parametrize("step", ["sts", "s3"])
def test_投递工具_下一步_登录阶段的意外错误(aws: Aws, tmp_path: Path, step: str) -> None:
    def session(profile: str) -> Any:
        made = aws.session(profile)
        real = made.client

        def client(service: str, **kwargs: Any) -> Any:
            if service == step:
                raise ssl.SSLError("secret detail")
            return real(service, **kwargs)

        made.client = client
        return made

    code, out = run(aws, folder_of(tmp_path), session_factory=session)

    assert code == 1
    assert out == "出错：SSLError。没有上传任何内容。\n"
    assert aws.objects() == []


def test_投递工具_下一步_图片读不了(tmp_path: Path) -> None:
    folder = folder_of(tmp_path)
    (folder / "home-zh.png").chmod(0)

    code, out = run(None, folder, "--dry-run")

    assert code == 1
    assert out == "读不了文件 'home-zh.png'（PermissionError）。没有上传任何内容。\n"


@pytest.mark.parametrize(
    ("happen", "status", "message"),
    [
        (
            lambda: _raise(EndpointConnectionError(endpoint_url="http://sts.invalid")),
            1,
            "核对身份时连不上：EndpointConnectionError。没有上传任何内容。过一会儿重跑。",
        ),
        (
            lambda: _sts_refuses("InvalidClientTokenId"),
            2,
            "登录配置 'default' 用不了：InvalidClientTokenId。"
            "没有上传任何内容。请检查这个登录配置。",
        ),
    ],
    ids=["连不上", "用不了"],
)
def test_投递工具_下一步_登录失败(
    aws: Aws, tmp_path: Path, happen: Callable[[], Any], status: int, message: str
) -> None:
    def session(profile: str) -> Any:
        made = aws.session(profile)
        made.events.register("before-send.sts.GetCallerIdentity", lambda **_: happen())
        return made

    code, out = run(aws, folder_of(tmp_path), session_factory=session)

    assert (code, out) == (status, message + "\n")


def test_投递工具_下一步_身份不符(aws: Aws, tmp_path: Path) -> None:
    login = ("--profile", "default", "--expect-user", "someone-else")

    code, out = run(aws, folder_of(tmp_path), login=login)

    assert code == 2
    assert out == (
        "身份不符：这个登录不是 IAM 用户 'someone-else'。没有上传任何内容。"
        "请换成对的 --profile 或 --expect-user。\n"
    )


def _sts_refuses(code: str) -> Any:
    from botocore.awsrequest import AWSResponse

    class Raw:
        def stream(self) -> Iterator[bytes]:
            yield f"<ErrorResponse><Error><Code>{code}</Code></Error></ErrorResponse>".encode()

    return AWSResponse("http://sts.invalid/", 403, {}, Raw())

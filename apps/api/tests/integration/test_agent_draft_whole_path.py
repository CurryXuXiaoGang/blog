"""The command and the inbox round together, against a bucket that answers as S3 does to the two
identities of deploy/cfn/base.yaml: AccessDenied for whatever is not granted and, neither of them
being able to list what it reads, for an object that is not there (S3 says 404 only to one that
may list). moto alone would answer 404.

Real PostgreSQL; the bucket is moto's, behind an endpoint that does not resolve (design D26).
"""

from __future__ import annotations

import asyncio
import io
import json
import logging
from collections.abc import AsyncIterator, Iterator
from dataclasses import dataclass
from pathlib import Path
from typing import Any

import boto3
import pytest
from botocore.awsrequest import AWSResponse
from botocore.exceptions import ClientError
from fastapi import FastAPI
from moto import mock_aws
from moto.core.models import DEFAULT_ACCOUNT_ID
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.content.inbox.processor import process_inbox
from app.content.inbox.service import DraftStore
from app.content.media.models import Media
from app.content.models import PostWorkingCopy
from app.core.db.session import create_inbox_session_factory
from scripts import agent_draft
from tests.image_samples import png
from tests.integration.admin_client import SITE, build_app

ENDPOINT = "http://s3.invalid"
REGION = "ap-southeast-1"
ACCOUNT = DEFAULT_ACCOUNT_ID
BUCKET = f"curryxu-blog-media-{ACCOUNT}-{REGION}"
USER = "robot"

# (operation, start of the key); for a listing, the one prefix it may name. The template that
# grants these is held to them by deploy/tests/assert_templates.py.
TASK_ROLE = {
    ("GetObject", ""),
    ("PutObject", ""),
    ("DeleteObject", ""),
    ("ListObjectsV2", "inbox/"),
}
UPLOADER = {("PutObject", "inbox/"), ("GetObject", "inbox-results/")}


@dataclass(frozen=True)
class Refusal:
    who: str
    operation: str
    key: str
    missing: bool  # granted, and refused because there is no such object


def _denied() -> AWSResponse:
    class Raw:
        def stream(self) -> Iterator[bytes]:
            yield b"<Error><Code>AccessDenied</Code><Message>Access Denied</Message></Error>"

    return AWSResponse(ENDPOINT, 403, {}, Raw())


def _restrict(
    client: Any, who: str, granted: set[tuple[str, str]], admin: Any, refusals: list[Refusal]
) -> Any:
    """Answer each call of `client` as S3 would for that identity, before moto sees it."""
    call: dict[str, Any] = {}

    def seen(params: dict[str, Any], model: Any, **_: Any) -> None:
        call.update(operation=model.name, params=dict(params))

    def judge(**_: Any) -> AWSResponse | None:
        operation, params = call["operation"], call["params"]
        if operation == "ListObjectsV2":
            key = params.get("Prefix", "")
            allowed = (operation, key) in granted
        else:
            key = params.get("Key", "")
            allowed = any(name == operation and key.startswith(start) for name, start in granted)
        missing = False
        if allowed and operation == "GetObject":
            try:
                admin.head_object(Bucket=BUCKET, Key=key)
            except ClientError:
                missing = True
        if allowed and not missing:
            return None
        refusals.append(Refusal(who, operation, key, missing))
        return _denied()

    client.meta.events.register("before-parameter-build.s3", seen)
    client.meta.events.register("before-send.s3", judge)
    return client


@pytest.fixture
def admin() -> Iterator[Any]:
    with mock_aws():
        client = boto3.session.Session().client("s3", region_name=REGION, endpoint_url=ENDPOINT)
        client.create_bucket(
            Bucket=BUCKET, CreateBucketConfiguration={"LocationConstraint": REGION}
        )
        yield client


@pytest.fixture
def refusals() -> list[Refusal]:
    return []


@pytest.fixture
async def app(postgres_url: str, admin: Any, refusals: list[Refusal]) -> AsyncIterator[FastAPI]:
    app = build_app(postgres_url, media_bucket=BUCKET, s3_endpoint_url=ENDPOINT)
    async with app.router.lifespan_context(app):
        # after the start, which makes the bucket of a local stand-in
        _restrict(app.state.storage._s3(), "api", TASK_ROLE, admin, refusals)
        yield app


class _Sts:
    def get_caller_identity(self) -> dict[str, str]:
        return {"Account": ACCOUNT, "Arn": f"arn:aws:iam::{ACCOUNT}:user/{USER}"}


class _Login:
    """The session of the uploader: who it is, and an S3 client held to its grants."""

    def __init__(self, admin: Any, refusals: list[Refusal]) -> None:
        self._admin = admin
        self._refusals = refusals

    def client(self, service: str, **kwargs: Any) -> Any:
        if service == "sts":
            return _Sts()
        client = boto3.session.Session().client("s3", **kwargs)
        return _restrict(client, "uploader", UPLOADER, self._admin, self._refusals)


def _folder(place: Path, title: str) -> Path:
    place.mkdir()
    manifest = {
        "version": 1,
        "slug": "hello",
        "title": title,
        "summary": "一句话",
        "images": {"home": "home.png"},
    }
    (place / "manifest.json").write_text(json.dumps(manifest))
    (place / "body.md").write_text("开头\n\n![示意图]({{home}})\n")
    (place / "home.png").write_bytes(png(16, 8))
    return place


async def _count(session: AsyncSession) -> tuple[int, int]:
    drafts = select(func.count()).select_from(PostWorkingCopy)
    found = (
        (await session.execute(drafts)).scalar_one(),
        (await session.execute(select(func.count()).select_from(Media))).scalar_one(),
    )
    await session.rollback()
    return found


def _keys(admin: Any, prefix: str) -> list[str]:
    listed = admin.list_objects_v2(Bucket=BUCKET, Prefix=prefix)
    return [entry["Key"] for entry in listed.get("Contents", [])]


async def test_投递走完整条路_没有列举权限时不存在的对象答拒绝访问(
    app: FastAPI,
    admin: Any,
    refusals: list[Refusal],
    db_session: AsyncSession,
    tmp_path: Path,
    caplog: pytest.LogCaptureFixture,
) -> None:
    state = app.state
    sessions = create_inbox_session_factory(state.session_factory)
    store = DraftStore(sessions, state.storage, state.clock, state.reader_memory, SITE)
    loop = asyncio.get_running_loop()

    async def deliver(folder: Path) -> tuple[int, str]:
        waited = [0.0]

        def sleep(seconds: float) -> None:
            """The api takes its round while the command waits."""
            waited[0] += seconds
            round_ = process_inbox(state.storage, sessions, store)
            asyncio.run_coroutine_threadsafe(round_, loop).result(timeout=60)

        out = io.StringIO()
        code = await asyncio.to_thread(
            agent_draft.main,
            [str(folder), "--profile", "default", "--expect-user", USER],
            session_factory=lambda _: _Login(admin, refusals),
            sleep=sleep,
            monotonic=lambda: waited[0],
            out=out,
        )
        # the first look finds no result yet; the round that follows leaves one
        assert waited[0] == 5
        assert _keys(admin, "inbox/") == []
        return code, out.getvalue()

    first = _folder(tmp_path / "first", "你好")

    code, saved = await deliver(first)
    assert code == 0 and "已保存" in saved and f"{SITE}/write/edit?id=" in saved
    assert await _count(db_session) == (1, 1)
    address = saved.splitlines()[-1]

    code, refused = await deliver(_folder(tmp_path / "other", "别的内容"))
    assert code == 1 and "拒绝：slug：" in refused
    assert await _count(db_session) == (1, 1)

    code, again = await deliver(first)
    assert code == 0 and "已存在" in again and again.splitlines()[-1] == address

    results = _keys(admin, "inbox-results/")
    assert len(results) == 3
    for key in results:  # as the bucket's lifecycle would, after 7 days
        admin.delete_object(Bucket=BUCKET, Key=key)

    code, after = await deliver(first)
    assert code == 0 and "已存在" in after and after.splitlines()[-1] == address
    assert await _count(db_session) == (1, 1)

    # both sides were told "denied" for results that were not there, and asked for nothing else
    assert {(r.who, r.operation, r.key.split("/")[0], r.missing) for r in refusals} == {
        ("api", "GetObject", "inbox-results", True),
        ("uploader", "GetObject", "inbox-results", True),
    }
    # which for a result not there yet is the ordinary answer: nothing is warned about
    assert [r.getMessage() for r in caplog.records if r.levelno >= logging.WARNING] == []

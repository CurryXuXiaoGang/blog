"""One round of the inbox: each package gets a result and leaves, unless storage or the database
is unavailable. A round holds the inbox lock per package, so two of them cannot cross.

Real PostgreSQL; the bucket is moto's, behind an endpoint that does not resolve (design D26).
"""

from __future__ import annotations

import asyncio
import functools
import inspect
import io
import json
import logging
import threading
import time
import uuid
import zipfile
from collections.abc import Callable, Coroutine, Iterator
from datetime import UTC, datetime, timedelta
from typing import Any

import boto3
import httpx
import pytest
from botocore.exceptions import ClientError
from fastapi import FastAPI
from moto import mock_aws
from moto.core.models import DEFAULT_ACCOUNT_ID
from moto.s3.models import s3_backends
from sqlalchemy import func, select, text
from sqlalchemy.exc import IntegrityError, InterfaceError, OperationalError
from sqlalchemy.exc import TimeoutError as PoolTimeoutError
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker
from urllib3.exceptions import SSLError

from app import main
from app.content import repositories
from app.content.inbox import processor
from app.content.inbox.package import MAX_PACKAGE_BYTES, Package, post_id, read_package
from app.content.inbox.processor import INBOX_PREFIX, RESULT_PREFIX, process_inbox, run_inbox
from app.content.inbox.service import DraftStore, Outcome
from app.content.media.models import Media
from app.content.models import PostWorkingCopy
from app.core.config import Settings
from app.core.db.session import (
    create_inbox_session_factory,
    create_session_factory,
    dispose_session_factory,
)
from app.core.quota import lock_quota
from app.core.storage import StorageUnavailable
from tests.image_samples import png
from tests.integration.admin_client import SITE, admin_client, build_app

ENDPOINT = "http://s3.invalid"
REGION = "ap-southeast-1"
BUCKET = "curryxu-media-test"
_BODY = "开头\n\n![示意图]({{home}})\n"
_START = datetime(2030, 1, 1, 15, 0, tzinfo=UTC)


@pytest.fixture
def bucket() -> Iterator[Any]:
    with mock_aws():
        client = boto3.session.Session().client("s3", region_name=REGION, endpoint_url=ENDPOINT)
        client.create_bucket(
            Bucket=BUCKET, CreateBucketConfiguration={"LocationConstraint": REGION}
        )
        yield client


@pytest.fixture
async def app(postgres_url: str, bucket: Any) -> Any:
    app = build_app(postgres_url, media_bucket=BUCKET, s3_endpoint_url=ENDPOINT)
    app.state.clock = lambda: _START
    async with app.router.lifespan_context(app):
        yield app


@pytest.fixture
def sessions(app: FastAPI) -> async_sessionmaker[AsyncSession]:
    """What the inbox is processed with."""
    return create_inbox_session_factory(app.state.session_factory)


@pytest.fixture
def store(app: FastAPI, sessions: async_sessionmaker[AsyncSession]) -> DraftStore:
    state = app.state
    return DraftStore(sessions, state.storage, state.clock, state.reader_memory, SITE)


@pytest.fixture
def run(
    app: FastAPI, sessions: async_sessionmaker[AsyncSession], store: DraftStore
) -> Callable[[], Coroutine[Any, Any, None]]:
    """One round."""
    return lambda: process_inbox(app.state.storage, sessions, store)


def _zip(body: str = _BODY, *, replace: bool = False, title: str = "你好") -> bytes:
    manifest: dict[str, object] = {
        "version": 1,
        "slug": "hello",
        "title": title,
        "summary": "一句话",
        "images": {"home": "home.png"},
    }
    if replace:
        manifest["replace"] = True
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w") as archive:
        archive.writestr("manifest.json", json.dumps(manifest))
        archive.writestr("body.md", body)
        archive.writestr("home.png", png(20, 10))
    return buffer.getvalue()


def _package(data: bytes) -> Package:
    return read_package(data)


def _key(digit: str) -> str:
    return f"{INBOX_PREFIX}{digit * 32}.zip"


def _result_key(key: str) -> str:
    return RESULT_PREFIX + key.removeprefix(INBOX_PREFIX).removesuffix(".zip") + ".json"


def _send(bucket: Any, key: str, data: bytes, *, after: int = 0) -> None:
    """Put an object as if it arrived `after` seconds past the start."""
    bucket.put_object(Bucket=BUCKET, Key=key, Body=data)
    stored = s3_backends[DEFAULT_ACCOUNT_ID]["aws"].buckets[BUCKET].keys[key]
    stored.last_modified = (_START + timedelta(seconds=after)).replace(tzinfo=None)


def _keys(bucket: Any, prefix: str) -> list[str]:
    listed = bucket.list_objects_v2(Bucket=BUCKET, Prefix=prefix)
    return [entry["Key"] for entry in listed.get("Contents", [])]


def _result(bucket: Any, key: str) -> dict[str, Any]:
    response = bucket.get_object(Bucket=BUCKET, Key=_result_key(key))
    assert response["ContentType"] == "application/json"
    result: dict[str, Any] = json.loads(response["Body"].read())
    return result


async def _drafts(session: AsyncSession) -> list[str]:
    """The bodies of the drafts that are not deleted."""
    query = select(PostWorkingCopy.body_markdown).where(PostWorkingCopy.deleted_at.is_(None))
    bodies = list((await session.execute(query)).scalars())
    await session.rollback()
    return bodies


async def _images(session: AsyncSession) -> int:
    count = (await session.execute(select(func.count()).select_from(Media))).scalar_one()
    await session.rollback()
    return count


def _raising(error: BaseException) -> Callable[..., Coroutine[Any, Any, Any]]:
    async def broken(*args: object, **kwargs: object) -> Any:
        raise error

    return broken


async def test_收件内容按期清除_处理完即删(
    run: Callable[[], Coroutine[Any, Any, None]], bucket: Any, db_session: AsyncSession
) -> None:
    _send(bucket, _key("a"), _zip())

    await run()

    assert _keys(bucket, INBOX_PREFIX) == []
    draft_id = post_id(_package(_zip()))
    assert _result(bucket, _key("a")) == {
        "status": "saved",
        "message": "已保存",
        "editUrl": f"{SITE}/write/edit?id={draft_id}",
        "errors": [],
    }
    assert len(await _drafts(db_session)) == 1


async def test_投递方得到结果_已存在带同一编辑地址(
    run: Callable[[], Coroutine[Any, Any, None]], bucket: Any
) -> None:
    _send(bucket, _key("a"), _zip())
    _send(bucket, _key("b"), _zip(), after=1)

    await run()

    first, second = _result(bucket, _key("a")), _result(bucket, _key("b"))
    assert (first["status"], second["status"]) == ("saved", "exists")
    assert second["editUrl"] == first["editUrl"]


async def test_投递方得到结果_意外错误(
    run: Callable[[], Coroutine[Any, Any, None]],
    store: DraftStore,
    bucket: Any,
    monkeypatch: pytest.MonkeyPatch,
    caplog: pytest.LogCaptureFixture,
) -> None:
    monkeypatch.setattr(store, "store", _raising(RuntimeError("boom")))
    _send(bucket, _key("a"), _zip())

    await run()

    result = _result(bucket, _key("a"))
    assert result == {"status": "failed", "message": "处理投递包时出错", "errors": []}
    assert _keys(bucket, INBOX_PREFIX) == []
    logged = [r.getMessage() for r in caplog.records if r.name == processor.__name__]
    assert any(_key("a") in line and "RuntimeError" in line for line in logged)
    assert "boom" not in caplog.text
    assert all(r.exc_info is None for r in caplog.records)


async def test_投递方得到结果_数据库拒绝写入不算暂时失败(
    run: Callable[[], Coroutine[Any, Any, None]],
    store: DraftStore,
    bucket: Any,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    error = IntegrityError("insert", None, Exception("boom"))
    monkeypatch.setattr(store, "store", _raising(error))
    _send(bucket, _key("a"), _zip())

    await run()

    assert _result(bucket, _key("a"))["status"] == "failed"
    assert _keys(bucket, INBOX_PREFIX) == []


def _temporary() -> dict[str, BaseException]:
    gone = Exception("gone")
    return {
        "storage": StorageUnavailable(),
        "operational": OperationalError("select 1", None, gone),
        "interface": InterfaceError("select 1", None, gone),
        "pool": PoolTimeoutError("pool exhausted"),
        "invalidated": IntegrityError("select 1", None, gone, connection_invalidated=True),
        "os": ConnectionResetError("gone"),
    }


@pytest.mark.parametrize("kind", list(_temporary()))
async def test_投递方得到结果_暂时失败保留包(
    kind: str,
    run: Callable[[], Coroutine[Any, Any, None]],
    store: DraftStore,
    bucket: Any,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    calls: list[Package] = []

    async def broken(package: Package) -> Outcome:
        calls.append(package)
        raise _temporary()[kind]

    monkeypatch.setattr(store, "store", broken)
    _send(bucket, _key("a"), _zip())
    _send(bucket, _key("b"), _zip(title="另一篇"), after=1)

    await run()

    assert _keys(bucket, INBOX_PREFIX) == [_key("a"), _key("b")]
    assert _keys(bucket, RESULT_PREFIX) == []
    assert len(calls) == 1  # the round ended there


@pytest.mark.parametrize("step", ["list_keys", "lock", "check", "read", "write_result", "delete"])
async def test_收件处理不影响读者和写作_哪一步暂时失败都不抛出(
    step: str,
    run: Callable[[], Coroutine[Any, Any, None]],
    app: FastAPI,
    bucket: Any,
    db_session: AsyncSession,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    _send(bucket, _key("a"), _zip())
    _send(bucket, _key("b"), _zip(title="另一篇"), after=1)
    storage = app.state.storage
    with monkeypatch.context() as patch:
        if step == "lock":
            gone = OperationalError("select 1", None, Exception("gone"))
            patch.setattr(processor, "lock_quota", _raising(gone))
        else:
            name = {
                "list_keys": "list_keys",
                "check": "get_limited",
                "read": "get_limited",
                "write_result": "put",
                "delete": "delete",
            }[step]
            real = getattr(storage, name)

            async def broken(key: str, *args: Any, **kwargs: Any) -> Any:
                ours = {
                    "check": key.startswith(RESULT_PREFIX),
                    "read": key.startswith(INBOX_PREFIX),
                    "write_result": key.startswith(RESULT_PREFIX),
                }
                if ours.get(step, True):
                    raise StorageUnavailable
                return await real(key, *args, **kwargs)

            patch.setattr(storage, name, broken)

        await run()

    assert _keys(bucket, INBOX_PREFIX) == [_key("a"), _key("b")]
    assert _keys(bucket, RESULT_PREFIX) == ([_result_key(_key("a"))] if step == "delete" else [])

    await run()  # the next round carries on

    assert _keys(bucket, INBOX_PREFIX) == []
    # stored before the result could not be written: the retry finds it
    first = "exists" if step == "write_result" else "saved"
    assert _result(bucket, _key("a"))["status"] == first
    assert _result(bucket, _key("b"))["status"] == "rejected"  # the address is taken
    assert len(await _drafts(db_session)) == 1


async def test_收件处理_损坏的包不挡后面的(
    run: Callable[[], Coroutine[Any, Any, None]], bucket: Any, db_session: AsyncSession
) -> None:
    _send(bucket, _key("a"), b"not a zip")
    _send(bucket, _key("b"), _zip(), after=1)

    await run()

    broken = _result(bucket, _key("a"))
    assert broken["status"] == "rejected"
    assert "editUrl" not in broken
    assert [(e["field"], e["code"]) for e in broken["errors"]] == [("package", "corrupt")]
    assert broken["message"] == broken["errors"][0]["message"]
    assert _result(bucket, _key("b"))["status"] == "saved"
    assert _keys(bucket, INBOX_PREFIX) == []
    assert len(await _drafts(db_session)) == 1


async def test_收件处理_超限对象记拒绝(
    run: Callable[[], Coroutine[Any, Any, None]], bucket: Any
) -> None:
    _send(bucket, _key("a"), bytes(MAX_PACKAGE_BYTES + 1))

    await run()

    result = _result(bucket, _key("a"))
    assert result["status"] == "rejected"
    assert [(e["field"], e["code"]) for e in result["errors"]] == [("package", "too_large")]
    assert _keys(bucket, INBOX_PREFIX) == []


async def test_收件处理不影响读者和写作_解包不在事件循环上(
    run: Callable[[], Coroutine[Any, Any, None]], bucket: Any, monkeypatch: pytest.MonkeyPatch
) -> None:
    threads: list[threading.Thread] = []

    def watched(data: bytes) -> Package:
        threads.append(threading.current_thread())
        return read_package(data)

    monkeypatch.setattr(processor, "read_package", watched)
    _send(bucket, _key("a"), _zip())

    await run()

    assert len(threads) == 1
    assert threads[0] is not threading.current_thread()


async def test_收件处理_不合规的键直接删(
    run: Callable[[], Coroutine[Any, Any, None]],
    store: DraftStore,
    bucket: Any,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(store, "store", _raising(AssertionError("must not be stored")))
    name = "a" * 32
    for key in (
        "inbox/",
        "inbox/readme.txt",
        f"inbox/{'A' * 32}.zip",
        f"inbox/{'a' * 31}.zip",
        f"inbox/sub/{name}.zip",
        f"inbox/{name}.zip.bak",
        f"inbox/{name}.zip\n",
    ):
        _send(bucket, key, _zip())

    await run()

    assert _keys(bucket, INBOX_PREFIX) == []
    assert _keys(bucket, RESULT_PREFIX) == []


async def test_收件内容按期清除_结果已在只删包(
    run: Callable[[], Coroutine[Any, Any, None]],
    store: DraftStore,
    bucket: Any,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    calls: list[Package] = []

    async def stored(package: Package) -> Outcome:
        calls.append(package)
        return Outcome("saved", "已保存", uuid.uuid4())

    monkeypatch.setattr(store, "store", stored)
    _send(bucket, _key("a"), _zip())
    bucket.put_object(Bucket=BUCKET, Key=_result_key(_key("a")), Body=b"as it was")

    await run()

    assert calls == []
    assert _keys(bucket, INBOX_PREFIX) == []
    response = bucket.get_object(Bucket=BUCKET, Key=_result_key(_key("a")))
    assert response["Body"].read() == b"as it was"


async def test_收件处理_列到后已不在的包跳过(
    run: Callable[[], Coroutine[Any, Any, None]],
    app: FastAPI,
    bucket: Any,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    async def listed(prefix: str, *, limit: int = 100) -> list[str]:
        return [_key("a"), _key("b")]

    monkeypatch.setattr(app.state.storage, "list_keys", listed)
    _send(bucket, _key("b"), _zip())

    await run()

    assert _keys(bucket, RESULT_PREFIX) == [_result_key(_key("b"))]


async def _until_both(session: AsyncSession, arrived: Callable[[], bool]) -> None:
    """Until the second processor is here too, or is held back by a lock."""
    waiting = text("SELECT count(*) FROM pg_locks WHERE NOT granted")
    for _ in range(1000):  # about ten seconds
        held = (await session.execute(waiting)).scalar_one()
        await session.rollback()
        if held or arrived():
            return
        await asyncio.sleep(0.01)
    pytest.fail("the second processor never got going")


async def test_重复投递_两个处理者并发(
    run: Callable[[], Coroutine[Any, Any, None]],
    store: DraftStore,
    bucket: Any,
    db_session: AsyncSession,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Two packages of the same content, and two rounds that both list both."""
    real = store.store
    entered = 0
    first_in = asyncio.Event()

    async def together(package: Package) -> Outcome:
        nonlocal entered
        entered += 1
        if entered == 1:
            first_in.set()
            await _until_both(db_session, lambda: entered > 1)
        return await real(package)

    monkeypatch.setattr(store, "store", together)
    _send(bucket, _key("a"), _zip())
    _send(bucket, _key("b"), _zip(), after=1)

    first = asyncio.ensure_future(run())
    await asyncio.wait_for(first_in.wait(), 10)
    await asyncio.gather(first, run())

    assert len(await _drafts(db_session)) == 1
    assert await _images(db_session) == 1
    assert entered == 2  # each package once
    statuses = [_result(bucket, _key(digit))["status"] for digit in "ab"]
    assert statuses == ["saved", "exists"]
    assert _keys(bucket, INBOX_PREFIX) == []


async def test_按要求替换_两个处理者各拿一版(
    app: FastAPI,
    sessions: async_sessionmaker[AsyncSession],
    store: DraftStore,
    bucket: Any,
    db_session: AsyncSession,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """One round listed before the next version arrived, the other has only that one left."""
    older, newer = _zip(replace=True), _zip(_BODY + "改过的一版\n", replace=True)
    _send(bucket, _key("a"), older)
    _send(bucket, _key("b"), newer, after=1)
    storage = app.state.storage
    listings = [[_key("a")], [_key("b")]]

    async def listed(prefix: str, *, limit: int = 100) -> list[str]:
        return listings.pop(0)

    monkeypatch.setattr(storage, "list_keys", listed)
    real = repositories.insert_working_copy
    inserting = 0
    first_in = asyncio.Event()

    async def together(
        session: AsyncSession,
        draft_id: uuid.UUID,
        content: dict[str, str],
        *,
        owner_id: str | None,
    ) -> bool:
        nonlocal inserting
        inserting += 1
        if inserting == 1:
            first_in.set()
            await _until_both(db_session, lambda: inserting > 1)
        return await real(session, draft_id, content, owner_id=owner_id)

    monkeypatch.setattr(repositories, "insert_working_copy", together)

    def round_() -> Coroutine[Any, Any, None]:
        return process_inbox(storage, sessions, store)

    first = asyncio.ensure_future(round_())
    await asyncio.wait_for(first_in.wait(), 10)
    await asyncio.gather(first, round_())

    [body] = await _drafts(db_session)
    assert "改过的一版" in body
    assert [_result(bucket, _key(digit))["status"] for digit in "ab"] == ["saved", "saved"]


async def test_按要求替换_倒序列出也按投递先后(
    run: Callable[[], Coroutine[Any, Any, None]], bucket: Any, db_session: AsyncSession
) -> None:
    # the later one has the smaller name, so the bucket lists it first
    _send(bucket, _key("f"), _zip(replace=True))
    _send(bucket, _key("0"), _zip(_BODY + "改过的一版\n", replace=True), after=1)
    assert _keys(bucket, INBOX_PREFIX) == [_key("0"), _key("f")]

    await run()

    [body] = await _drafts(db_session)
    assert "改过的一版" in body


async def test_按要求替换_前一版暂时失败后一个不先处理(
    run: Callable[[], Coroutine[Any, Any, None]],
    app: FastAPI,
    bucket: Any,
    db_session: AsyncSession,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    _send(bucket, _key("f"), _zip(replace=True))
    _send(bucket, _key("0"), _zip(_BODY + "改过的一版\n", replace=True), after=1)
    storage = app.state.storage
    real = storage.put
    failures = [StorageUnavailable()]  # once: the next version would get through

    async def put(key: str, data: bytes, content_type: str) -> None:
        if failures:
            raise failures.pop()
        await real(key, data, content_type)

    monkeypatch.setattr(storage, "put", put)

    await run()

    assert _keys(bucket, INBOX_PREFIX) == [_key("0"), _key("f")]
    assert _keys(bucket, RESULT_PREFIX) == []
    assert await _drafts(db_session) == []

    await run()

    [body] = await _drafts(db_session)
    assert "改过的一版" in body
    assert _keys(bucket, INBOX_PREFIX) == []


async def test_收件处理_日志不含包里的内容(
    run: Callable[[], Coroutine[Any, Any, None]], bucket: Any, caplog: pytest.LogCaptureFixture
) -> None:
    caplog.set_level(logging.DEBUG, logger="app")
    _send(bucket, _key("a"), _zip(title="不该进日志的标题"))

    await run()

    assert f"key={_key('a')} status=saved" in caplog.text
    assert "不该进日志的标题" not in caplog.text


async def test_收件处理_读不了的对象拒绝(
    run: Callable[[], Coroutine[Any, Any, None]], bucket: Any, db_session: AsyncSession
) -> None:
    """An archived object cannot be read however often it is tried."""
    bucket.put_object(Bucket=BUCKET, Key=_key("a"), Body=_zip(), StorageClass="GLACIER")
    stored = s3_backends[DEFAULT_ACCOUNT_ID]["aws"].buckets[BUCKET].keys[_key("a")]
    stored.last_modified = _START.replace(tzinfo=None)
    _send(bucket, _key("b"), _zip(), after=1)

    await run()

    result = _result(bucket, _key("a"))
    assert result == {
        "status": "rejected",
        "message": "读不了这个投递包，请重新投递",
        "errors": [
            {"field": "package", "code": "unreadable", "message": "读不了这个投递包，请重新投递"}
        ],
    }
    assert _result(bucket, _key("b"))["status"] == "saved"
    assert _keys(bucket, INBOX_PREFIX) == []
    assert len(await _drafts(db_session)) == 1


async def test_收件内容按期清除_读不了的结果也算已有(
    run: Callable[[], Coroutine[Any, Any, None]], bucket: Any, db_session: AsyncSession
) -> None:
    _send(bucket, _key("a"), _zip())
    bucket.put_object(Bucket=BUCKET, Key=_result_key(_key("a")), Body=b"{}", StorageClass="GLACIER")

    await run()

    assert _keys(bucket, INBOX_PREFIX) == []
    assert await _drafts(db_session) == []


@pytest.mark.parametrize(
    "error",
    [ClientError({"Error": {"Code": "SlowDown"}}, "GetObject"), SSLError("cut off")],
    ids=["throttled", "while_reading"],
)
async def test_投递方得到结果_读包暂时失败保留包(
    error: Exception,
    run: Callable[[], Coroutine[Any, Any, None]],
    app: FastAPI,
    bucket: Any,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    _send(bucket, _key("a"), _zip())
    client = app.state.storage._s3()
    real = client.get_object

    class Broken:
        def read(self, amount: int) -> bytes:
            raise error

        def close(self) -> None:
            pass

    def get_object(**request: Any) -> Any:
        if not request["Key"].startswith(INBOX_PREFIX):
            return real(**request)
        if isinstance(error, ClientError):
            raise error
        return {"Body": Broken(), "ContentLength": 3}

    monkeypatch.setattr(client, "get_object", get_object)

    await run()

    assert _keys(bucket, INBOX_PREFIX) == [_key("a")]
    assert _keys(bucket, RESULT_PREFIX) == []


@pytest.mark.parametrize("stuck", ["lock", "store"])
async def test_收件处理不影响读者和写作_一个包等得太久就结束本轮(
    stuck: str,
    run: Callable[[], Coroutine[Any, Any, None]],
    store: DraftStore,
    bucket: Any,
    db_session: AsyncSession,
    monkeypatch: pytest.MonkeyPatch,
    caplog: pytest.LogCaptureFixture,
) -> None:
    assert processor.PACKAGE_TIMEOUT_SECONDS == 900
    _send(bucket, _key("a"), _zip())
    with monkeypatch.context() as patch:
        patch.setattr(processor, "PACKAGE_TIMEOUT_SECONDS", 0.5)
        if stuck == "lock":
            await lock_quota(db_session, "agent-inbox")  # held by someone else
        else:

            async def never(package: Package) -> Outcome:
                await asyncio.Event().wait()
                raise AssertionError

            patch.setattr(store, "store", never)

        await asyncio.wait_for(run(), 10)

    assert _keys(bucket, INBOX_PREFIX) == [_key("a")]
    assert _keys(bucket, RESULT_PREFIX) == []
    assert f"key='{_key('a')}' status=deferred error=TimeoutError" in caplog.text
    await db_session.rollback()

    await run()  # nothing is left held

    assert _result(bucket, _key("a"))["status"] == "saved"


async def test_收件处理_外来的键在日志里加引号(
    run: Callable[[], Coroutine[Any, Any, None]], bucket: Any, caplog: pytest.LogCaptureFixture
) -> None:
    key = "inbox/a status=saved\nb"
    _send(bucket, key, b"")

    await run()

    messages = [r.getMessage() for r in caplog.records if r.name == processor.__name__]
    assert messages == [f"inbox: key={key!r} status=discarded"]


async def test_收件处理_读取被拒绝的包跳过(
    run: Callable[[], Coroutine[Any, Any, None]],
    app: FastAPI,
    bucket: Any,
    monkeypatch: pytest.MonkeyPatch,
    caplog: pytest.LogCaptureFixture,
) -> None:
    """AccessDenied also answers for an object that is not there: it is never a rejection."""
    _send(bucket, _key("a"), _zip())
    _send(bucket, _key("b"), _zip(), after=1)
    client = app.state.storage._s3()
    real = client.get_object

    def get_object(**request: Any) -> Any:
        if request["Key"] == _key("a"):
            raise ClientError({"Error": {"Code": "AccessDenied"}}, "GetObject")
        return real(**request)

    monkeypatch.setattr(client, "get_object", get_object)

    await run()

    assert _keys(bucket, INBOX_PREFIX) == [_key("a")]
    assert _keys(bucket, RESULT_PREFIX) == [_result_key(_key("b"))]
    assert _result(bucket, _key("b"))["status"] == "saved"
    # one line for the package that could not be read, none for the results not there yet
    warnings = [r for r in caplog.records if r.levelno >= logging.WARNING]
    assert [r.getMessage() for r in warnings] == [
        f"object storage: read skipped error=AccessDenied key={_key('a')!r}"
    ]
    assert warnings[0].exc_info is None


async def test_收件处理_列收件处被拒绝时每轮记一行(
    run: Callable[[], Coroutine[Any, Any, None]],
    app: FastAPI,
    bucket: Any,
    monkeypatch: pytest.MonkeyPatch,
    caplog: pytest.LogCaptureFixture,
) -> None:
    _send(bucket, _key("a"), _zip())

    def refused(**_: Any) -> Any:
        raise ClientError({"Error": {"Code": "AccessDenied"}}, "ListObjectsV2")

    monkeypatch.setattr(app.state.storage._s3(), "list_objects_v2", refused)

    await run()
    await run()

    assert _keys(bucket, INBOX_PREFIX) == [_key("a")]
    warnings = [r for r in caplog.records if r.levelno >= logging.WARNING]
    line = "object storage: list skipped error=AccessDenied prefix='inbox/'"
    assert [r.getMessage() for r in warnings] == [line, line]
    assert all(r.exc_info is None for r in warnings)


# The database waits of inbox processing are bounded; nothing else's are changed.


async def _settings_of(session: AsyncSession) -> tuple[int, str, str]:
    """The connection and its two time limits, as this transaction sees them."""
    query = text(
        "SELECT pg_backend_pid(), current_setting('lock_timeout'), "
        "current_setting('statement_timeout')"
    )
    row = (await session.execute(query)).one()
    return row[0], row[1], row[2]


async def test_收件处理不影响读者和写作_每个事务都限时(
    sessions: async_sessionmaker[AsyncSession],
) -> None:
    async with sessions() as session:
        first = await _settings_of(session)
        await session.commit()
        second = await _settings_of(session)
        await session.rollback()
        third = await _settings_of(session)

    assert [seen[1:] for seen in (first, second, third)] == [("10min", "11min")] * 3


@pytest.fixture
def no_image_sweep(monkeypatch: pytest.MonkeyPatch) -> None:
    """Without the pass the app makes at start, which would take a pooled connection meanwhile."""

    async def never(*_: object) -> None:
        return

    monkeypatch.setattr("app.main.run_sweep", never)


@pytest.mark.usefixtures("no_image_sweep")
@pytest.mark.parametrize("end", ["commit", "rollback"])
async def test_收件处理不影响读者和写作_限时不随连接带给别的会话(
    end: str, app: FastAPI, sessions: async_sessionmaker[AsyncSession]
) -> None:
    ordinary = app.state.session_factory
    async with ordinary() as session:
        before = await _settings_of(session)
    async with sessions() as session:
        inbox = await _settings_of(session)
        await getattr(session, end)()
    async with ordinary() as session:
        after = await _settings_of(session)

    assert inbox[0] == after[0]  # the same pooled connection
    assert inbox[1:] != before[1:]
    assert after[1:] == before[1:]


@pytest.mark.parametrize("limit", ["lock", "statement"])
async def test_收件处理不影响读者和写作_数据库等待超时按暂时失败(
    limit: str,
    app: FastAPI,
    bucket: Any,
    db_session: AsyncSession,
    caplog: pytest.LogCaptureFixture,
) -> None:
    """A held lock makes the round wait; each limit on its own ends it."""
    state = app.state
    short = create_inbox_session_factory(
        state.session_factory,
        lock_timeout=0.3 if limit == "lock" else 60,
        statement_timeout=0.3 if limit == "statement" else 60,
    )
    store = DraftStore(short, state.storage, state.clock, state.reader_memory, SITE)
    _send(bucket, _key("a"), _zip())
    _send(bucket, _key("b"), _zip(title="另一篇"), after=1)
    if limit == "lock":
        await lock_quota(db_session, "agent-inbox")
    else:
        # held against the store, which runs after the inbox lock is taken
        await db_session.execute(text("LOCK TABLE post_working_copies IN ACCESS EXCLUSIVE MODE"))

    await asyncio.wait_for(process_inbox(state.storage, short, store), 10)

    assert _keys(bucket, INBOX_PREFIX) == [_key("a"), _key("b")]
    assert _keys(bucket, RESULT_PREFIX) == []
    assert f"key='{_key('a')}' status=deferred error=OperationalError" in caplog.text
    await db_session.rollback()

    await process_inbox(state.storage, short, store)

    # the oldest first: it takes the address
    assert _result(bucket, _key("a"))["status"] == "saved"
    assert _result(bucket, _key("b"))["status"] == "rejected"


async def test_收件处理不影响读者和写作_连不上数据库保留包(
    app: FastAPI, store: DraftStore, bucket: Any, caplog: pytest.LogCaptureFixture
) -> None:
    settings = Settings(app_env="local", database_url="postgresql+psycopg://x:x@127.0.0.1:1/x")
    unreachable = create_session_factory(settings)
    _send(bucket, _key("a"), _zip())
    try:
        await asyncio.wait_for(
            process_inbox(app.state.storage, create_inbox_session_factory(unreachable), store), 30
        )
    finally:
        await dispose_session_factory(unreachable)

    assert _keys(bucket, INBOX_PREFIX) == [_key("a")]
    assert _keys(bucket, RESULT_PREFIX) == []
    assert "status=deferred error=OperationalError" in caplog.text


def _inbox_app(postgres_url: str, **settings: Any) -> FastAPI:
    app = build_app(postgres_url, **settings)
    app.state.clock = lambda: _START
    return app


def _run_often(monkeypatch: pytest.MonkeyPatch) -> None:
    """The app's own loop, without the minute between rounds."""
    monkeypatch.setattr(main, "run_inbox", functools.partial(run_inbox, interval=0.02))


async def _until(seen: Callable[[], object]) -> None:
    for _ in range(1000):
        if seen():
            return
        await asyncio.sleep(0.01)
    raise AssertionError("it did not happen")


@pytest.mark.parametrize("error", [StorageUnavailable(), RuntimeError("boom")])
async def test_收件处理不影响读者和写作_收件处读不出来下一轮继续(
    error: Exception,
    postgres_url: str,
    bucket: Any,
    monkeypatch: pytest.MonkeyPatch,
    caplog: pytest.LogCaptureFixture,
) -> None:
    _run_often(monkeypatch)
    app = _inbox_app(postgres_url, media_bucket=BUCKET, s3_endpoint_url=ENDPOINT)
    listing = app.state.storage.list_keys
    broken, failures = True, 0

    async def list_keys(prefix: str) -> list[str]:
        nonlocal failures
        if broken:
            failures += 1
            raise error
        keys: list[str] = await listing(prefix)
        return keys

    monkeypatch.setattr(app.state.storage, "list_keys", list_keys)
    _send(bucket, _key("a"), _zip())

    async with admin_client(postgres_url, app=app) as author:
        await _until(lambda: failures)
        draft = {"id": str(uuid.uuid4()), "slug": "public", "title": "公开", "summary": "一句话"}
        created = await author.post("/api/v1/admin/posts", json={**draft, "bodyMarkdown": "正文"})
        assert created.status_code == 201, created.text
        published = await author.post(
            f"/api/v1/admin/posts/{draft['id']}/publish",
            json={"version": created.json()["version"]},
        )
        assert published.status_code == 200, published.text

        seen = failures
        await _until(lambda: failures > seen)
        transport = httpx.ASGITransport(app=app, raise_app_exceptions=False)
        async with httpx.AsyncClient(transport=transport, base_url="http://test") as reader:
            assert (await reader.get("/api/v1/posts/public")).status_code == 200
        saved = await author.put(
            f"/api/v1/admin/posts/{draft['id']}",
            json={
                "version": published.json()["version"],
                "slug": "public",
                "title": "公开",
                "summary": "一句话",
                "bodyMarkdown": "改过",
            },
        )
        assert saved.status_code == 200, saved.text

        broken = False
        await _until(lambda: _keys(bucket, RESULT_PREFIX))

    assert _result(bucket, _key("a"))["status"] == "saved"
    assert "boom" not in caplog.text


async def test_收件处理不影响读者和写作_启动后先等一个周期再查(
    app: FastAPI,
    sessions: async_sessionmaker[AsyncSession],
    store: DraftStore,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    calls: list[str] = []

    async def list_keys(prefix: str) -> list[str]:
        calls.append(prefix)
        return []

    monkeypatch.setattr(app.state.storage, "list_keys", list_keys)
    assert inspect.signature(run_inbox).parameters["interval"].default == 60
    task = asyncio.create_task(run_inbox(app.state.storage, sessions, store))
    await asyncio.sleep(0.05)

    assert calls == []
    task.cancel()
    with pytest.raises(asyncio.CancelledError):
        await task


@pytest.mark.parametrize("configured", [True, False])
async def test_收件处理_lifespan启停(
    configured: bool, postgres_url: str, monkeypatch: pytest.MonkeyPatch
) -> None:
    events: list[str] = []
    tasks: list[asyncio.Task[Any] | None] = []

    async def run(*args: object) -> None:
        tasks.append(asyncio.current_task())
        try:
            await asyncio.Event().wait()
        finally:
            await asyncio.sleep(0.05)  # what a cancelled round still has to put away
            events.append("inbox stopped")

    async def disposing(factory: async_sessionmaker[AsyncSession]) -> None:
        events.append("database released")
        await dispose_session_factory(factory)

    monkeypatch.setattr(main, "run_inbox", run)
    monkeypatch.setattr(main, "dispose_session_factory", disposing)
    settings = {"media_bucket": BUCKET, "s3_endpoint_url": ENDPOINT} if configured else {}
    app = _inbox_app(postgres_url, **settings)
    # an unreachable stand-in only costs a warning at startup, and takes a while to give up
    monkeypatch.setattr(app.state.storage, "ensure_bucket", _raising(StorageUnavailable()))

    async with app.router.lifespan_context(app):
        await asyncio.sleep(0.01)
        assert len(tasks) == configured
        assert not any(task is None or task.done() for task in tasks)

    assert all(task is not None and task.cancelled() for task in tasks)
    assert events == ["inbox stopped"] * configured + ["database released"]


async def test_收件处理不影响读者和写作_只有收件的会话限时(
    postgres_url: str, monkeypatch: pytest.MonkeyPatch
) -> None:
    given: list[Any] = []

    async def run(*args: object) -> None:
        given.extend(args)

    monkeypatch.setattr(main, "run_inbox", run)
    app = _inbox_app(postgres_url, media_bucket=BUCKET, s3_endpoint_url=ENDPOINT)
    monkeypatch.setattr(app.state.storage, "ensure_bucket", _raising(StorageUnavailable()))

    async with app.router.lifespan_context(app):
        await asyncio.sleep(0.01)
        storage, sessions, store = given
        for factory in (sessions, store._sessions):
            async with factory() as session:
                assert (await _settings_of(session))[1:] == ("10min", "11min")
        # what web requests use
        async with app.state.session_factory() as session:
            assert (await _settings_of(session))[1:] == ("0", "0")

    assert storage is app.state.storage


@pytest.mark.parametrize("waiting_for", ["database", "storage"])
async def test_收件处理不影响读者和写作_处理到一半停机(
    waiting_for: str,
    postgres_url: str,
    bucket: Any,
    db_session: AsyncSession,
    monkeypatch: pytest.MonkeyPatch,
    caplog: pytest.LogCaptureFixture,
) -> None:
    _run_often(monkeypatch)
    app = _inbox_app(postgres_url, media_bucket=BUCKET, s3_endpoint_url=ENDPOINT)
    reading = threading.Event()
    if waiting_for == "database":
        # held against the store, which runs under the inbox lock
        await db_session.execute(text("LOCK TABLE post_working_copies IN ACCESS EXCLUSIVE MODE"))
    else:

        async def get_limited(key: str, limit: int, **_: bool) -> bytes | None:
            if key.startswith(RESULT_PREFIX):
                return None

            def slow() -> None:
                reading.set()
                time.sleep(0.5)

            await asyncio.to_thread(slow)
            return _zip()

        monkeypatch.setattr(app.state.storage, "get_limited", get_limited)
    _send(bucket, _key("a"), _zip())

    async with asyncio.timeout(20):
        async with app.router.lifespan_context(app):
            if waiting_for == "database":
                waits = text("SELECT count(*) FROM pg_locks WHERE NOT granted")
                async with app.state.session_factory() as session:
                    for _ in range(1000):
                        if (await session.execute(waits)).scalar_one():
                            break
                        await asyncio.sleep(0.01)
                    else:
                        raise AssertionError("the round never waited for the database")
            else:
                await _until(reading.is_set)

    await db_session.rollback()
    assert _keys(bucket, INBOX_PREFIX) == [_key("a")]
    assert _keys(bucket, RESULT_PREFIX) == []
    assert [r for r in caplog.records if r.levelno >= logging.ERROR or r.exc_info] == []
    # the inbox lock went with the stopped round
    async with asyncio.timeout(5):
        await lock_quota(db_session, "agent-inbox")
    await db_session.rollback()

"""The object storage adapter, against moto in this process (design D13, D26).

The endpoint does not resolve, so a test that forgot the mock could not reach anything.
"""

from __future__ import annotations

import asyncio
import logging
import threading
import time
from collections.abc import Iterator
from concurrent.futures import ThreadPoolExecutor
from datetime import UTC, datetime
from typing import Any

import boto3
import pytest
from botocore.exceptions import ClientError, EndpointConnectionError
from moto import mock_aws
from urllib3.exceptions import SSLError

from app.core.config import Settings
from app.core.storage import (
    ObjectStorage,
    ObjectTooLarge,
    ObjectUnreadable,
    StorageUnavailable,
    storage_from_settings,
)
from app.main import create_app

ENDPOINT = "http://s3.invalid"
REGION = "ap-southeast-1"
BUCKET = "curryxu-media-test"
_DATABASE_URL = "postgresql+psycopg://x:x@127.0.0.1:1/x"


def _storage(bucket: str | None = BUCKET, endpoint_url: str | None = ENDPOINT) -> ObjectStorage:
    return ObjectStorage(bucket, endpoint_url=endpoint_url, region=REGION)


def _raw() -> Any:
    return boto3.session.Session().client("s3", region_name=REGION, endpoint_url=ENDPOINT)


@pytest.fixture
def mocked() -> Iterator[None]:
    with mock_aws():
        yield


@pytest.fixture
async def storage(mocked: None) -> ObjectStorage:
    store = _storage()
    await store.ensure_bucket()
    return store


@pytest.fixture
def client_creations(monkeypatch: pytest.MonkeyPatch) -> list[str]:
    """Records every boto3 client built; without one no request can be sent."""
    created: list[str] = []
    real = boto3.session.Session.client

    def spy(self: boto3.session.Session, service_name: str, *args: Any, **kwargs: Any) -> Any:
        created.append(service_name)
        return real(self, service_name, *args, **kwargs)

    monkeypatch.setattr(boto3.session.Session, "client", spy)
    return created


async def test_存储__写入后读回一致且带内容类型(storage: ObjectStorage) -> None:
    await storage.put("media/a.png", b"\x89PNG bytes", "image/png")

    assert await storage.get("media/a.png") == b"\x89PNG bytes"
    assert _raw().head_object(Bucket=BUCKET, Key="media/a.png")["ContentType"] == "image/png"


async def test_存储__读不存在的键返回None(storage: ObjectStorage) -> None:
    assert await storage.get("media/missing.png") is None


@pytest.mark.parametrize("code", ["AccessDenied", "NoSuchKey"])
async def test_存储__没有ListBucket时的AccessDenied也按没有处理(
    storage: ObjectStorage, monkeypatch: pytest.MonkeyPatch, code: str
) -> None:
    def refuse(**_: object) -> None:
        raise ClientError({"Error": {"Code": code}}, "Operation")

    client = storage._s3()
    monkeypatch.setattr(client, "get_object", refuse)
    monkeypatch.setattr(client, "copy_object", refuse)

    assert await storage.get("media/a.png") is None
    assert await storage.copy("media/a.png", "trash/a.png") is False


async def test_存储__复制后两处都在_删除后只剩副本(storage: ObjectStorage) -> None:
    await storage.put("media/a.png", b"bytes", "image/png")

    assert await storage.copy("media/a.png", "trash/a.png") is True
    await storage.delete("media/a.png")

    assert await storage.get("media/a.png") is None
    assert await storage.get("trash/a.png") == b"bytes"


async def test_存储__复制不存在的源返回False(storage: ObjectStorage) -> None:
    assert await storage.copy("media/missing.png", "trash/missing.png") is False


async def test_存储__对象在不在(storage: ObjectStorage) -> None:
    await storage.put("trash/a.png", b"bytes", "image/png")

    assert await storage.exists("trash/a.png") is True
    assert await storage.exists("trash/missing.png") is False


@pytest.mark.parametrize(("code", "answer"), [("403", False), ("404", False), ("500", None)])
async def test_存储__查对象在不在时拒绝访问按不在(
    storage: ObjectStorage, monkeypatch: pytest.MonkeyPatch, code: str, answer: bool | None
) -> None:
    def refuse(**_: object) -> None:
        raise ClientError({"Error": {"Code": code}}, "HeadObject")

    monkeypatch.setattr(storage._s3(), "head_object", refuse)

    if answer is None:
        with pytest.raises(StorageUnavailable):
            await storage.exists("k")
    else:
        assert await storage.exists("k") is answer


async def test_存储__桶已存在时再建不报错(storage: ObjectStorage) -> None:
    await storage.ensure_bucket()


@pytest.mark.parametrize(
    "operation",
    ["put", "get", "get_limited", "list_keys", "copy", "exists", "delete", "ensure_bucket"],
)
async def test_存储不可用__没有配置桶时不建客户端(
    operation: str, client_creations: list[str]
) -> None:
    store = _storage(bucket=None)
    arguments: dict[str, tuple[object, ...]] = {
        "put": ("k", b"", "image/png"),
        "get": ("k",),
        "get_limited": ("k", 1),
        "list_keys": ("inbox/",),
        "copy": ("k", "l"),
        "exists": ("k",),
        "delete": ("k",),
        "ensure_bucket": (),
    }

    with pytest.raises(StorageUnavailable) as unavailable:
        await getattr(store, operation)(*arguments[operation])

    assert unavailable.value.status_code == 503
    assert unavailable.value.message == "图片存储暂时不可用"
    assert unavailable.value.extra == {"code": "storage_unavailable"}
    assert client_creations == []


async def test_存储不可用__非生产没设端点时当作没有配置(client_creations: list[str]) -> None:
    settings = Settings(app_env="local", database_url=_DATABASE_URL, media_bucket=BUCKET)

    with pytest.raises(StorageUnavailable):
        await storage_from_settings(settings).put("k", b"", "image/png")

    assert client_creations == []


@pytest.mark.parametrize(("app_env", "endpoint_url"), [("local", ENDPOINT), ("production", None)])
async def test_存储__应用按配置装上存储(
    mocked: None, app_env: str, endpoint_url: str | None, client_creations: list[str]
) -> None:
    settings = Settings.model_validate(
        {
            "app_env": app_env,
            "database_url": _DATABASE_URL,
            "media_bucket": BUCKET,
            "s3_endpoint_url": endpoint_url,
        }
    )
    store: ObjectStorage = create_app(settings).state.storage
    assert client_creations == []  # built on first use only

    # the bucket exists already; in production there is no endpoint, so this is (mocked) AWS itself
    boto3.session.Session().client(
        "s3", region_name=REGION, endpoint_url=endpoint_url
    ).create_bucket(Bucket=BUCKET, CreateBucketConfiguration={"LocationConstraint": REGION})
    await store.put("k", b"v", "image/png")

    assert await store.get("k") == b"v"


async def test_存储不可用__端点连不上时抛出() -> None:
    # no mock here: proves the test endpoint leads nowhere
    with pytest.raises(StorageUnavailable) as unavailable:
        await _storage().put("k", b"", "image/png")

    assert isinstance(unavailable.value.__cause__, EndpointConnectionError)


async def test_存储不可用__桶不存在时抛出(mocked: None) -> None:
    with pytest.raises(StorageUnavailable):
        await _storage().put("k", b"", "image/png")
    with pytest.raises(StorageUnavailable):
        await _storage().get("k")


def test_存储__凭据只来自占位值() -> None:
    credentials = boto3.session.Session().get_credentials()

    assert credentials is not None
    assert (credentials.access_key, credentials.secret_key) == ("local", "local")


def test_存储__测试进程里没给端点也连不到真实AWS() -> None:
    # building a client sends nothing; this is where its requests would go
    client = boto3.session.Session().client("s3", region_name=REGION)

    assert client.meta.endpoint_url == ENDPOINT


def test_存储__超时与重试上限() -> None:
    config = _storage()._s3().meta.config

    assert (config.connect_timeout, config.read_timeout) == (3, 10)
    assert config.retries["total_max_attempts"] == 2


async def test_存储__同时读桶至多8个(monkeypatch: pytest.MonkeyPatch) -> None:
    # enough threads that only the adapter's own limit can hold the count down
    asyncio.get_running_loop().set_default_executor(ThreadPoolExecutor(max_workers=32))
    store = _storage()
    lock = threading.Lock()
    full = threading.Event()
    running = peak = 0

    def slow_read(bucket: str, key: str) -> bytes:
        nonlocal running, peak
        with lock:
            running += 1
            peak = max(peak, running)
            if running == 8:
                full.set()
        full.wait(20)  # however slowly the threads start
        time.sleep(0.05)  # time for a ninth
        with lock:
            running -= 1
        return b""

    monkeypatch.setattr(store, "_read", slow_read)

    await asyncio.gather(*(store.get(f"k{number}") for number in range(24)))

    assert peak == 8


async def test_本地存储__非生产设了端点时启动即建桶(mocked: None, postgres_url: str) -> None:
    settings = Settings(
        app_env="local", database_url=postgres_url, media_bucket=BUCKET, s3_endpoint_url=ENDPOINT
    )
    app = create_app(settings)

    async with app.router.lifespan_context(app):
        assert [b["Name"] for b in _raw().list_buckets()["Buckets"]] == [BUCKET]


async def test_本地存储__生产启动时不建桶(mocked: None, postgres_url: str) -> None:
    settings = Settings.model_validate(
        {
            "app_env": "production",
            "database_url": postgres_url,
            "media_bucket": BUCKET,
            "s3_endpoint_url": ENDPOINT,
        }
    )
    app = create_app(settings)

    async with app.router.lifespan_context(app):
        assert _raw().list_buckets()["Buckets"] == []


async def test_本地存储__替身没起来时应用照常启动(
    postgres_url: str, caplog: pytest.LogCaptureFixture
) -> None:
    # no mock: the endpoint is unreachable, and posts must still be served
    settings = Settings(
        app_env="local", database_url=postgres_url, media_bucket=BUCKET, s3_endpoint_url=ENDPOINT
    )
    app = create_app(settings)

    async with app.router.lifespan_context(app):
        pass

    assert ("app.main", logging.WARNING, "the local image bucket could not be created") in (
        caplog.record_tuples
    )


async def test_storage_list_keys_按时间从早到晚_时刻相同按键名(
    storage: ObjectStorage, monkeypatch: pytest.MonkeyPatch
) -> None:
    early, late = datetime(2030, 1, 1, tzinfo=UTC), datetime(2030, 1, 2, tzinfo=UTC)
    asked: list[dict[str, object]] = []

    def listed(**request: object) -> dict[str, object]:
        asked.append(request)
        entries = [("inbox/a", late), ("inbox/c", early), ("inbox/b", early)]
        return {"Contents": [{"Key": key, "LastModified": when} for key, when in entries]}

    monkeypatch.setattr(storage._s3(), "list_objects_v2", listed)

    assert await storage.list_keys("inbox/", limit=7) == ["inbox/b", "inbox/c", "inbox/a"]
    assert asked == [{"Bucket": BUCKET, "Prefix": "inbox/", "MaxKeys": 7}]


async def test_storage_list_keys_只列前缀下的键(storage: ObjectStorage) -> None:
    assert await storage.list_keys("inbox/") == []
    await storage.put("inbox/a", b"", "text/plain")
    await storage.put("inbox-results/a", b"", "text/plain")

    assert await storage.list_keys("inbox/") == ["inbox/a"]


async def test_storage_list_keys_无列举权限返回空(
    storage: ObjectStorage, monkeypatch: pytest.MonkeyPatch
) -> None:
    def refuse(**_: object) -> None:
        raise ClientError({"Error": {"Code": "AccessDenied"}}, "ListObjectsV2")

    monkeypatch.setattr(storage._s3(), "list_objects_v2", refuse)

    assert await storage.list_keys("inbox/") == []


async def test_storage_list_keys_其他错误按存储不可用(mocked: None) -> None:
    with pytest.raises(StorageUnavailable):
        await _storage().list_keys("inbox/")  # no such bucket


class _Body:
    """A response body that notes how much was asked of it."""

    def __init__(self, data: bytes) -> None:
        self.data = data
        self.asked: list[int] = []
        self.closed = False

    def read(self, amount: int) -> bytes:
        self.asked.append(amount)
        # as a socket may: less than was asked for
        chunk, self.data = self.data[: min(amount, 4)], self.data[min(amount, 4) :]
        return chunk

    def close(self) -> None:
        self.closed = True


def _answer(
    storage: ObjectStorage, monkeypatch: pytest.MonkeyPatch, body: _Body, length: int
) -> None:
    def get_object(**_: object) -> dict[str, object]:
        return {"Body": body, "ContentLength": length}

    monkeypatch.setattr(storage._s3(), "get_object", get_object)


async def test_storage_get_limited_超限不读内容(
    storage: ObjectStorage, monkeypatch: pytest.MonkeyPatch
) -> None:
    body = _Body(b"x" * 11)
    _answer(storage, monkeypatch, body, 11)

    with pytest.raises(ObjectTooLarge):
        await storage.get_limited("k", 10)

    assert body.asked == []
    assert body.closed


async def test_storage_get_limited_实际更大时至多读上限加一(
    storage: ObjectStorage, monkeypatch: pytest.MonkeyPatch
) -> None:
    body = _Body(b"x" * 100)
    _answer(storage, monkeypatch, body, 3)  # the declared size is not believed

    with pytest.raises(ObjectTooLarge):
        await storage.get_limited("k", 10)

    assert len(body.data) == 100 - 11
    assert body.closed


async def test_storage_get_limited_分段到达也读全(
    storage: ObjectStorage, monkeypatch: pytest.MonkeyPatch
) -> None:
    _answer(storage, monkeypatch, _Body(b"0123456789"), 10)

    assert await storage.get_limited("k", 10) == b"0123456789"


async def test_storage_get_limited_读到整个对象或没有(storage: ObjectStorage) -> None:
    await storage.put("k", b"12345", "text/plain")

    assert await storage.get_limited("k", 5) == b"12345"
    with pytest.raises(ObjectTooLarge):
        await storage.get_limited("k", 4)
    assert await storage.get_limited("missing", 5) is None


def test_storage_configured_有没有配置桶() -> None:
    assert _storage().configured is True
    assert _storage(bucket=None).configured is False


def _failing(storage: ObjectStorage, monkeypatch: pytest.MonkeyPatch, error: Exception) -> None:
    def fail(**_: object) -> None:
        raise error

    client = storage._s3()
    monkeypatch.setattr(client, "get_object", fail)
    monkeypatch.setattr(client, "copy_object", fail)


@pytest.mark.parametrize("code", ["InvalidObjectState", "InvalidRequest"])
async def test_storage_get_limited_读不了的对象单独报出(
    storage: ObjectStorage, monkeypatch: pytest.MonkeyPatch, code: str
) -> None:
    _failing(storage, monkeypatch, ClientError({"Error": {"Code": code}}, "GetObject"))

    with pytest.raises(ObjectUnreadable):
        await storage.get_limited("k", 10)
    # the reads and copies the site makes answer as before
    with pytest.raises(StorageUnavailable):
        await storage.get("k")
    with pytest.raises(StorageUnavailable):
        await storage.copy("k", "l")


@pytest.mark.parametrize(
    "error",
    [
        *(
            ClientError({"Error": {"Code": code}}, "GetObject")
            for code in ("SlowDown", "InternalError", "ServiceUnavailable", "RequestTimeout", "New")
        ),
        EndpointConnectionError(endpoint_url=ENDPOINT),
    ],
    ids=["SlowDown", "InternalError", "ServiceUnavailable", "RequestTimeout", "New", "connection"],
)
async def test_storage_get_limited_其他错误按存储不可用(
    storage: ObjectStorage, monkeypatch: pytest.MonkeyPatch, error: Exception
) -> None:
    _failing(storage, monkeypatch, error)

    with pytest.raises(StorageUnavailable):
        await storage.get_limited("k", 10)


async def test_storage_get_limited_读内容时任何错误按存储不可用(
    storage: ObjectStorage, monkeypatch: pytest.MonkeyPatch
) -> None:
    class Broken(_Body):
        def read(self, amount: int) -> bytes:
            raise SSLError("cut off")  # not one of botocore's

    body = Broken(b"")
    _answer(storage, monkeypatch, body, 3)

    with pytest.raises(StorageUnavailable):
        await storage.get_limited("k", 10)

    assert body.closed

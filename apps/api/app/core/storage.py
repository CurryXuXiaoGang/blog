"""Object storage for images: S3, or a local stand-in (design D13, D14).

boto3 blocks, so every call runs in a thread. Credentials are never configured here: in production
they come from the task role.
"""

from __future__ import annotations

import asyncio
import logging
import threading
from collections.abc import Callable
from typing import Any

import boto3
from botocore.config import Config
from botocore.exceptions import BotoCoreError, ClientError

from app.core.config import Settings
from app.core.errors import ServiceUnavailableError

logger = logging.getLogger(__name__)

_CLIENT_CONFIG = Config(
    connect_timeout=3,
    read_timeout=10,
    retries={"total_max_attempts": 2, "mode": "standard"},
)
# Whole objects are read into memory. This bounds the concurrent bucket reads only; what is held
# until it is sent is bounded by the byte budget of the readers (design D38).
_MAX_CONCURRENT_READS = 8
# without ListBucket, S3 answers AccessDenied for a key that does not exist (design D15)
_ABSENT = frozenset({"NoSuchKey", "AccessDenied"})
# reading the same object again gets the same answer
# a HEAD answer has no body to name the error in, only the status
_ABSENT_HEAD = _ABSENT | {"403", "404"}
_UNREADABLE = frozenset({"InvalidObjectState", "InvalidRequest"})


class ObjectTooLarge(Exception):
    """The object is larger than the reader takes."""


class ObjectUnreadable(Exception):
    """The object cannot be read, however often it is tried."""


class StorageUnavailable(ServiceUnavailableError):
    def __init__(self, *, headers: dict[str, str] | None = None) -> None:
        super().__init__(
            "图片存储暂时不可用", headers=headers, extra={"code": "storage_unavailable"}
        )


def _error_code(error: ClientError) -> str:
    return str(error.response.get("Error", {}).get("Code", ""))


class ObjectStorage:
    def __init__(self, bucket: str | None, *, endpoint_url: str | None, region: str) -> None:
        self._bucket = bucket
        self._endpoint_url = endpoint_url
        self._region = region
        self._client: Any = None
        self._client_lock = threading.Lock()
        self._reads = asyncio.Semaphore(_MAX_CONCURRENT_READS)

    async def put(self, key: str, data: bytes, content_type: str) -> None:
        await self._run(
            lambda bucket: self._s3().put_object(
                Bucket=bucket, Key=key, Body=data, ContentType=content_type
            )
        )

    async def get(self, key: str) -> bytes | None:
        """The whole object, or None when there is none."""
        async with self._reads:
            return await self._run(lambda bucket: self._read(bucket, key))

    async def get_limited(
        self, key: str, limit: int, *, warn_if_refused: bool = False
    ) -> bytes | None:
        """`get` for an object someone else wrote: ObjectTooLarge past `limit` bytes, having
        read at most one more than that; ObjectUnreadable when trying again cannot help.

        `warn_if_refused` is for an object known to be there, so that AccessDenied is worth a
        line in the log: for a missing one it is the ordinary answer."""
        async with self._reads:
            return await self._run(
                lambda bucket: self._read_limited(bucket, key, limit, warn_if_refused)
            )

    async def list_keys(self, prefix: str, *, limit: int = 100) -> list[str]:
        """Keys under `prefix`, the longest waiting first; those of one instant by name.

        One request: past `limit` objects, only the first `limit` by name are seen. Empty when
        listing is not allowed.
        """

        def listed(bucket: str) -> list[str]:
            try:
                response = self._s3().list_objects_v2(Bucket=bucket, Prefix=prefix, MaxKeys=limit)
            except ClientError as error:
                if _error_code(error) == "AccessDenied":
                    logger.warning(
                        "object storage: list skipped error=AccessDenied prefix=%r", prefix
                    )
                    return []
                raise
            entries = response.get("Contents", [])
            entries.sort(key=lambda entry: (entry["LastModified"], entry["Key"]))
            return [entry["Key"] for entry in entries]

        return await self._run(listed)

    @property
    def configured(self) -> bool:
        return self._bucket is not None

    async def copy(self, source: str, target: str) -> bool:
        """False when there is no source object."""

        def copy_object(bucket: str) -> bool:
            try:
                self._s3().copy_object(
                    Bucket=bucket, Key=target, CopySource={"Bucket": bucket, "Key": source}
                )
            except ClientError as error:
                if _error_code(error) in _ABSENT:
                    return False
                raise
            return True

        return await self._run(copy_object)

    async def exists(self, key: str) -> bool:
        """False when there is no object, and when looking at it is refused."""

        def head_object(bucket: str) -> bool:
            try:
                self._s3().head_object(Bucket=bucket, Key=key)
            except ClientError as error:
                if _error_code(error) in _ABSENT_HEAD:
                    return False
                raise
            return True

        return await self._run(head_object)

    async def delete(self, key: str) -> None:
        await self._run(lambda bucket: self._s3().delete_object(Bucket=bucket, Key=key))

    async def ensure_bucket(self) -> None:
        """For local stand-ins, which start empty. Production's bucket already exists."""

        def create(bucket: str) -> None:
            location: dict[str, Any] = {}
            if self._region != "us-east-1":  # which S3 refuses to be named
                location["CreateBucketConfiguration"] = {"LocationConstraint": self._region}
            try:
                self._s3().create_bucket(Bucket=bucket, **location)
            except ClientError as error:
                if _error_code(error) != "BucketAlreadyOwnedByYou":
                    raise

        await self._run(create)

    async def _run[T](self, operation: Callable[[str], T]) -> T:
        bucket = self._bucket
        if bucket is None:
            raise StorageUnavailable
        try:
            return await asyncio.to_thread(operation, bucket)
        except (BotoCoreError, ClientError) as error:
            reason = _error_code(error) if isinstance(error, ClientError) else type(error).__name__
            logger.warning("object storage failed: %s", reason)
            raise StorageUnavailable from error

    def _read(self, bucket: str, key: str) -> bytes | None:
        response = self._open(bucket, key)
        if response is None:
            return None
        data: bytes = response["Body"].read()
        return data

    def _read_limited(
        self, bucket: str, key: str, limit: int, warn_if_refused: bool
    ) -> bytes | None:
        try:
            response = self._open(bucket, key, warn_if_refused=warn_if_refused)
        except ClientError as error:
            if _error_code(error) in _UNREADABLE:
                raise ObjectUnreadable from error
            raise
        if response is None:
            return None
        body = response["Body"]
        try:
            if response["ContentLength"] > limit:
                raise ObjectTooLarge
            data = bytearray()
            try:
                # a read may return less than asked for; only an empty one is the end
                while len(data) <= limit and (chunk := body.read(limit + 1 - len(data))):
                    data += chunk
            # botocore does not wrap everything the connection underneath can raise
            except Exception as error:
                logger.warning("object storage failed: %s", type(error).__name__)
                raise StorageUnavailable from error
            if len(data) > limit:
                raise ObjectTooLarge
            return bytes(data)
        finally:
            body.close()

    def _open(self, bucket: str, key: str, *, warn_if_refused: bool = False) -> Any:
        """The response to reading the object, or None when there is none."""
        try:
            return self._s3().get_object(Bucket=bucket, Key=key)
        except ClientError as error:
            if _error_code(error) in _ABSENT:
                if warn_if_refused and _error_code(error) == "AccessDenied":
                    logger.warning("object storage: read skipped error=AccessDenied key=%r", key)
                return None
            raise

    def _s3(self) -> Any:
        """Built on first use: an app that never touches images needs no AWS configuration."""
        with self._client_lock:
            if self._client is None:
                self._client = boto3.session.Session().client(
                    "s3",
                    region_name=self._region,
                    endpoint_url=self._endpoint_url,
                    config=_CLIENT_CONFIG,
                )
            return self._client


def storage_from_settings(settings: Settings) -> ObjectStorage:
    """Outside production, no endpoint means no storage: never a request to real AWS."""
    usable = settings.is_production or settings.s3_endpoint_url is not None
    return ObjectStorage(
        settings.media_bucket if usable else None,
        endpoint_url=settings.s3_endpoint_url,
        region=settings.aws_region,
    )

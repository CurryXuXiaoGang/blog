from __future__ import annotations

from typing import Any

import pytest

from app.core.auth.keys import resolve_auth_keys
from app.core.config import Settings


def _prod_settings(**kwargs: Any) -> Settings:
    return Settings(
        app_env="production", database_url="postgresql+psycopg://x:x@localhost/x", **kwargs
    )


def _local_settings(**kwargs: Any) -> Settings:
    return Settings(app_env="local", database_url="postgresql+psycopg://x:x@localhost/x", **kwargs)


def test_resolve_auth_keys__生产模式三项都给时原样返回() -> None:
    settings = _prod_settings(
        jwt_access_secret="access-secret-32-bytes-padding!!",
        jwt_refresh_secret="refresh-secret-32bytes-padding!!",
        auth_hash_secret="hash-secret-value-32bytes-pad!!",
    )
    keys = resolve_auth_keys(settings)
    assert keys.access == b"access-secret-32-bytes-padding!!"
    assert keys.refresh == b"refresh-secret-32bytes-padding!!"
    assert keys.code_hash == b"hash-secret-value-32bytes-pad!!"


def test_resolve_auth_keys__生产模式缺jwt_access_secret抛RuntimeError() -> None:
    settings = _prod_settings(
        jwt_refresh_secret="refresh-secret-32bytes-padding!!",
        auth_hash_secret="hash-secret-value-32bytes-pad!!",
    )
    with pytest.raises(RuntimeError) as exc_info:
        resolve_auth_keys(settings)
    assert "JWT_ACCESS_SECRET" in str(exc_info.value)


def test_resolve_auth_keys__生产模式缺jwt_refresh_secret抛RuntimeError() -> None:
    settings = _prod_settings(
        jwt_access_secret="access-secret-32-bytes-padding!!",
        auth_hash_secret="hash-secret-value-32bytes-pad!!",
    )
    with pytest.raises(RuntimeError) as exc_info:
        resolve_auth_keys(settings)
    assert "JWT_REFRESH_SECRET" in str(exc_info.value)


def test_resolve_auth_keys__生产模式缺auth_hash_secret抛RuntimeError() -> None:
    settings = _prod_settings(
        jwt_access_secret="access-secret-32-bytes-padding!!",
        jwt_refresh_secret="refresh-secret-32bytes-padding!!",
    )
    with pytest.raises(RuntimeError) as exc_info:
        resolve_auth_keys(settings)
    assert "AUTH_HASH_SECRET" in str(exc_info.value)


def test_resolve_auth_keys__访问与刷新密钥相同抛RuntimeError() -> None:
    same = "same-secret-value-32bytes-pad!!!"
    settings = _prod_settings(
        jwt_access_secret=same,
        jwt_refresh_secret=same,
        auth_hash_secret="hash-secret-value-32bytes-pad!!",
    )
    with pytest.raises(RuntimeError):
        resolve_auth_keys(settings)


def test_resolve_auth_keys__本地模式全缺时返回三把各32字节() -> None:
    settings = _local_settings()
    keys = resolve_auth_keys(settings)
    assert len(keys.access) == 32
    assert len(keys.refresh) == 32
    assert len(keys.code_hash) == 32
    assert keys.access != keys.refresh
    assert keys.access != keys.code_hash
    assert keys.refresh != keys.code_hash


def test_resolve_auth_keys__本地模式两次调用结果不同() -> None:
    settings = _local_settings()
    keys1 = resolve_auth_keys(settings)
    keys2 = resolve_auth_keys(settings)
    assert keys1.access != keys2.access
    assert keys1.refresh != keys2.refresh
    assert keys1.code_hash != keys2.code_hash


def test_resolve_auth_keys__本地模式给了一项则那项原样用_其余随机() -> None:
    given_access = b"given-access-secret-32bytes-pad!"
    settings = _local_settings(jwt_access_secret="given-access-secret-32bytes-pad!")
    keys = resolve_auth_keys(settings)
    assert keys.access == given_access
    assert len(keys.refresh) == 32
    assert len(keys.code_hash) == 32
    assert keys.refresh != keys.access

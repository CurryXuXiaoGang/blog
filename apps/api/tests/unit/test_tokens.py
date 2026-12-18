from __future__ import annotations

import base64
import json
from datetime import UTC, datetime
from typing import Any
from uuid import UUID

import jwt
import pytest

from app.core.auth.keys import AuthKeys
from app.core.auth.tokens import InvalidTokenError, TokenService
from app.core.config import Settings
from tests.fakes import FakeClock

USER_ID = UUID("12345678-1234-5678-1234-567812345678")


@pytest.fixture
def fixed_keys() -> AuthKeys:
    return AuthKeys(
        access=b"access-key-fixed-32-bytes-padded!",
        refresh=b"refresh-key-fixed-32-bytes-paddd!",
        code_hash=b"code-hash-fixed-32-bytes-paddded!",
    )


@pytest.fixture
def clock() -> FakeClock:
    return FakeClock(start=datetime(2026, 12, 14, 8, 0, 5, tzinfo=UTC))


@pytest.fixture
def settings() -> Settings:
    return Settings(
        app_env="local",
        database_url="postgresql+asyncpg://test:test@localhost/test",
    )


@pytest.fixture
def service(fixed_keys: AuthKeys, settings: Settings, clock: FakeClock) -> TokenService:
    return TokenService(keys=fixed_keys, settings=settings, clock=clock)


# ---------------------------------------------------------------------------
# decode — 成功路径
# ---------------------------------------------------------------------------


def test_decode__access_token_success(service: TokenService) -> None:
    pair = service.issue_pair(USER_ID)
    claims = service.decode(pair.access_token, "access")
    assert claims.sub == str(USER_ID)


def test_decode__refresh_token_success(service: TokenService) -> None:
    pair = service.issue_pair(USER_ID)
    claims = service.decode(pair.refresh_token, "refresh")
    assert claims.sub == str(USER_ID)


def test_decode__payload_keys_are_exactly_sub_iat_exp(service: TokenService) -> None:
    """不验签解码的载荷键恰好是 {"sub", "iat", "exp"}。"""
    pair = service.issue_pair(USER_ID)
    access_payload = jwt.decode(pair.access_token, options={"verify_signature": False})
    refresh_payload = jwt.decode(pair.refresh_token, options={"verify_signature": False})
    assert set(access_payload.keys()) == {"sub", "iat", "exp"}
    assert set(refresh_payload.keys()) == {"sub", "iat", "exp"}


def test_decode__access_ttl_is_7200(service: TokenService) -> None:
    """exp - iat for the access token must equal exactly 7200."""
    pair = service.issue_pair(USER_ID)
    payload = jwt.decode(pair.access_token, options={"verify_signature": False})
    assert payload["exp"] - payload["iat"] == 7200


def test_decode__refresh_ttl_is_2592000(service: TokenService) -> None:
    """exp - iat for the refresh token must equal exactly 2592000."""
    pair = service.issue_pair(USER_ID)
    payload = jwt.decode(pair.refresh_token, options={"verify_signature": False})
    assert payload["exp"] - payload["iat"] == 2592000


# ---------------------------------------------------------------------------
# decode — 失败路径
# ---------------------------------------------------------------------------


def test_decode__wrong_kind_access_as_refresh_raises_invalid_token(
    service: TokenService,
) -> None:
    """Access token used with kind='refresh' raises InvalidTokenError."""
    pair = service.issue_pair(USER_ID)
    with pytest.raises(InvalidTokenError):
        service.decode(pair.access_token, "refresh")


def test_decode__wrong_kind_refresh_as_access_raises_invalid_token(
    service: TokenService,
) -> None:
    """Refresh token used with kind='access' raises InvalidTokenError."""
    pair = service.issue_pair(USER_ID)
    with pytest.raises(InvalidTokenError):
        service.decode(pair.refresh_token, "access")


def test_decode__expired_raises_invalid_token(service: TokenService, clock: FakeClock) -> None:
    """Token expired after clock advances past exp."""
    pair = service.issue_pair(USER_ID)
    clock.advance(7201)  # access expires at iat + 7200
    with pytest.raises(InvalidTokenError):
        service.decode(pair.access_token, "access")


def test_decode__none_alg_raises_invalid_token(
    fixed_keys: AuthKeys, settings: Settings, clock: FakeClock
) -> None:
    """Token with alg=none must be rejected."""
    service = TokenService(keys=fixed_keys, settings=settings, clock=clock)
    hdr = (
        base64.urlsafe_b64encode(json.dumps({"alg": "none", "typ": "JWT"}).encode())
        .rstrip(b"=")
        .decode()
    )
    iat = int(clock.now().timestamp())
    pay = (
        base64.urlsafe_b64encode(
            json.dumps({"sub": str(USER_ID), "iat": iat, "exp": iat + 7200}).encode()
        )
        .rstrip(b"=")
        .decode()
    )
    none_token = f"{hdr}.{pay}."
    with pytest.raises(InvalidTokenError):
        service.decode(none_token, "access")


def test_decode__sub_not_uuid_raises_invalid_token(
    fixed_keys: AuthKeys, settings: Settings, clock: FakeClock
) -> None:
    """Signed token with non-UUID sub must be rejected."""
    service = TokenService(keys=fixed_keys, settings=settings, clock=clock)
    iat = int(clock.now().timestamp())
    token = jwt.encode(
        {"sub": "not-a-uuid", "iat": iat, "exp": iat + 7200},
        fixed_keys.access,
        algorithm="HS256",
    )
    with pytest.raises(InvalidTokenError):
        service.decode(token, "access")


# ---------------------------------------------------------------------------
# decode — 非数字 exp / iat
# ---------------------------------------------------------------------------


@pytest.mark.parametrize(
    ("exp_val", "iat_val"),
    [
        (None, 1000),  # exp 为 null
        ("abc", 1000),  # exp 为字符串
        (1000, None),  # iat 为 null
        ([1], 1000),  # exp 为列表
        (True, 1000),  # exp 为布尔值（int(True)==1，需显式拒绝）
    ],
    ids=["exp_null", "exp_string", "iat_null", "exp_list", "exp_bool"],
)
def test_tokens__签名有效但exp或iat不是数字时按无效令牌处理(
    fixed_keys: AuthKeys,
    settings: Settings,
    clock: FakeClock,
    exp_val: Any,
    iat_val: Any,
) -> None:
    """每种非法 exp/iat 类型都必须抛出 InvalidTokenError，不得透传 TypeError/ValueError。"""
    service = TokenService(keys=fixed_keys, settings=settings, clock=clock)
    token = jwt.encode(
        {"sub": str(USER_ID), "iat": iat_val, "exp": exp_val},
        fixed_keys.access,
        algorithm="HS256",
    )
    with pytest.raises(InvalidTokenError):
        service.decode(token, "access")

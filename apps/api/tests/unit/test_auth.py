"""Access token verification against a fake public key endpoint; nothing leaves the process."""

from __future__ import annotations

import asyncio
import dataclasses
import logging
import time
from collections.abc import Callable
from typing import Any

import httpx
import jwt
import pytest

from app.core.auth import Identity, TokenVerifier
from app.core.config import Settings
from app.core.errors import ForbiddenError, ServiceUnavailableError, UnauthorizedError
from app.main import create_app
from tests.auth_keys import ISSUER, claims, jwks, make_keypair, sign

KEY_1, JWK_1 = make_keypair("k1")
KEY_2, JWK_2 = make_keypair("k2")
OTHER_KEY, _ = make_keypair("k1")


class Clock:
    def __init__(self) -> None:
        self.now = 1000.0

    def __call__(self) -> float:
        return self.now


class KeyEndpoint:
    """MockTransport handler; ``respond`` can be swapped to rotate keys or to fail."""

    def __init__(self, *keys: dict[str, Any]) -> None:
        self.requests: list[httpx.Request] = []
        self.respond: Callable[[], httpx.Response]
        self.publish(*keys)

    def publish(self, *keys: dict[str, Any]) -> None:
        self.respond = lambda: httpx.Response(200, json=jwks(*keys))

    async def __call__(self, request: httpx.Request) -> httpx.Response:
        self.requests.append(request)
        await asyncio.sleep(0)
        return self.respond()


def _timeout() -> httpx.Response:
    raise httpx.ConnectTimeout("timed out")


FAILURES: dict[str, Callable[[], httpx.Response]] = {
    "超时": _timeout,
    "500": lambda: httpx.Response(500, json=jwks(JWK_1)),
    "非 JSON": lambda: httpx.Response(200, text="<html></html>"),
    "不是对象": lambda: httpx.Response(200, json=[JWK_1]),
    "空密钥集": lambda: httpx.Response(200, json=jwks()),
}


@pytest.fixture
def endpoint() -> KeyEndpoint:
    return KeyEndpoint(JWK_1)


@pytest.fixture
def clock() -> Clock:
    return Clock()


@pytest.fixture
def verifier(endpoint: KeyEndpoint, clock: Clock) -> TokenVerifier:
    http = httpx.AsyncClient(transport=httpx.MockTransport(endpoint))
    return TokenVerifier(ISSUER, http, clock)


async def _assert_unauthenticated(verifier: TokenVerifier, token: str | None) -> None:
    with pytest.raises(UnauthorizedError) as rejected:
        await verifier.verify(token)
    assert rejected.value.extra == {"code": "unauthenticated"}


async def _assert_unavailable(verifier: TokenVerifier, token: str) -> None:
    with pytest.raises(ServiceUnavailableError) as rejected:
        await verifier.verify(token)
    assert rejected.value.extra == {"code": "auth_unavailable"}


async def test_合格令牌(verifier: TokenVerifier, endpoint: KeyEndpoint) -> None:
    # extra claims are not a reason to refuse
    identity = await verifier.verify(sign(KEY_1, "k1", added_later=3))

    assert identity == Identity(sub="1001", mfa=True)
    with pytest.raises(dataclasses.FrozenInstanceError):
        identity.__setattr__("mfa", False)
    [request] = endpoint.requests
    assert str(request.url) == "https://curryxu.com/api/auth/jwks.json"
    assert set(request.extensions["timeout"].values()) == {3.0}


@pytest.mark.parametrize(
    ("claimed", "nickname", "nickname_rev"),
    [
        ({"nickname": "甲", "nickname_rev": 3}, "甲", 3),
        ({}, None, 0),
        ({"nickname_rev": 2}, None, 2),
        ({"nickname": ["甲"], "nickname_rev": "3"}, None, 0),
        ({"nickname": None, "nickname_rev": True}, None, 0),
        ({"nickname": "甲", "nickname_rev": -1}, "甲", 0),
        ({"nickname": "甲", "nickname_rev": 2**31}, "甲", 0),
    ],
    ids=["都有", "都没有", "未设昵称", "类型不对", "布尔不是次数", "负数", "超出数据库整数"],
)
async def test_只公开昵称__从令牌读昵称与修改次数(
    verifier: TokenVerifier, claimed: dict[str, Any], nickname: str | None, nickname_rev: int
) -> None:
    identity = await verifier.verify(sign(KEY_1, "k1", **claimed))

    assert (identity.nickname, identity.nickname_rev) == (nickname, nickname_rev)


BAD_TOKENS: dict[str, Callable[[], str | None]] = {
    "HS256": lambda: jwt.encode(claims(), "s" * 32, algorithm="HS256", headers={"kid": "k1"}),
    "RS512": lambda: jwt.encode(claims(), KEY_1, algorithm="RS512", headers={"kid": "k1"}),
    "他人私钥": lambda: sign(OTHER_KEY, "k1"),
    "iss 错": lambda: sign(KEY_1, "k1", iss="https://evil.example.test"),
    "缺 iss": lambda: sign(KEY_1, "k1", iss=...),
    "受众为别的应用": lambda: sign(KEY_1, "k1", aud="mysecretary-events"),
    "缺 aud": lambda: sign(KEY_1, "k1", aud=...),
    "过期 31 秒": lambda: sign(KEY_1, "k1", exp=int(time.time()) - 31),
    "缺 exp": lambda: sign(KEY_1, "k1", exp=...),
    "缺 sub": lambda: sign(KEY_1, "k1", sub=...),
    "sub 为数字": lambda: sign(KEY_1, "k1", sub=1001),
    "sub 为空串": lambda: sign(KEY_1, "k1", sub=""),
    "无 kid": lambda: sign(KEY_1, None),
    "kid 为空串": lambda: sign(KEY_1, ""),
    "None": lambda: None,
    "空串": lambda: "",
    "abc": lambda: "abc",
}


@pytest.mark.parametrize("case", BAD_TOKENS)
async def test_不合格令牌(verifier: TokenVerifier, case: str) -> None:
    await _assert_unauthenticated(verifier, BAD_TOKENS[case]())


@pytest.mark.parametrize("amr", [..., "mfa", ["pwd"], None, {"mfa": True}])
async def test_amr形状不对(verifier: TokenVerifier, amr: Any) -> None:
    identity = await verifier.verify(sign(KEY_1, "k1", amr=amr))

    assert identity.mfa is False


async def test_时钟误差与换钥__过期20秒通过(verifier: TokenVerifier) -> None:
    identity = await verifier.verify(sign(KEY_1, "k1", exp=int(time.time()) - 20))

    assert identity.sub == "1001"


async def test_时钟误差与换钥__新kid在30秒后通过且限频(
    verifier: TokenVerifier, endpoint: KeyEndpoint, clock: Clock
) -> None:
    await verifier.verify(sign(KEY_1, "k1"))
    endpoint.publish(JWK_1, JWK_2)

    clock.now += 30
    await verifier.verify(sign(KEY_2, "k2"))
    assert len(endpoint.requests) == 2

    clock.now += 29
    await _assert_unauthenticated(verifier, sign(KEY_2, "k3"))
    await _assert_unauthenticated(verifier, sign(KEY_2, "k4"))
    assert len(endpoint.requests) == 2


async def test_时钟误差与换钥__缓存一小时后撤下的公钥失效(
    verifier: TokenVerifier, endpoint: KeyEndpoint, clock: Clock
) -> None:
    await verifier.verify(sign(KEY_1, "k1"))
    endpoint.publish(JWK_2)

    clock.now += 3599
    await verifier.verify(sign(KEY_1, "k1"))
    assert len(endpoint.requests) == 1

    clock.now += 1
    await _assert_unauthenticated(verifier, sign(KEY_1, "k1"))
    assert len(endpoint.requests) == 2


async def test_公钥缓存__并发请求只取一次(verifier: TokenVerifier, endpoint: KeyEndpoint) -> None:
    token = sign(KEY_1, "k1")

    await asyncio.gather(verifier.verify(token), verifier.verify(token))

    assert len(endpoint.requests) == 1


@pytest.mark.parametrize("failure", FAILURES)
async def test_取不到公钥(verifier: TokenVerifier, endpoint: KeyEndpoint, failure: str) -> None:
    endpoint.respond = FAILURES[failure]

    await _assert_unavailable(verifier, sign(KEY_1, "k1"))


async def test_取不到公钥__恢复后可重试(
    verifier: TokenVerifier, endpoint: KeyEndpoint, clock: Clock
) -> None:
    token = sign(KEY_1, "k1")
    endpoint.respond = _timeout
    await _assert_unavailable(verifier, token)

    endpoint.publish(JWK_1)
    clock.now += 29
    await _assert_unavailable(verifier, token)
    assert len(endpoint.requests) == 1

    clock.now += 1
    assert (await verifier.verify(token)).sub == "1001"


async def test_取不到公钥__缓存过期且刷新失败时已知kid仍通过(
    verifier: TokenVerifier, endpoint: KeyEndpoint, clock: Clock
) -> None:
    await verifier.verify(sign(KEY_1, "k1"))
    endpoint.respond = _timeout
    clock.now += 3601

    assert (await verifier.verify(sign(KEY_1, "k1"))).sub == "1001"
    assert len(endpoint.requests) == 2
    await _assert_unavailable(verifier, sign(KEY_2, "k2"))


async def test_日志只记错误码与异常类名(
    verifier: TokenVerifier, endpoint: KeyEndpoint, caplog: pytest.LogCaptureFixture
) -> None:
    caplog.set_level(logging.DEBUG, logger="app.core.auth")
    expired = sign(KEY_1, "k1", sub="90909", exp=int(time.time()) - 31)
    await _assert_unauthenticated(verifier, expired)

    messages = [r.getMessage() for r in caplog.records if r.name == "app.core.auth"]
    assert messages == ["authentication failed: unauthenticated (ExpiredSignatureError)"]

    caplog.clear()
    endpoint.respond = _timeout
    unknown = sign(KEY_2, "k2", sub="90909")
    cold = TokenVerifier(ISSUER, httpx.AsyncClient(transport=httpx.MockTransport(endpoint)))
    await _assert_unavailable(cold, unknown)

    messages = [r.getMessage() for r in caplog.records if r.name == "app.core.auth"]
    assert messages == [
        "public keys not fetched (ConnectTimeout)",
        "authentication failed: auth_unavailable (ConnectTimeout)",
    ]
    assert unknown not in caplog.text and "90909" not in caplog.text


def _event(**overrides: Any) -> str:
    return sign(KEY_1, "k1", **{"aud": "blog-events", "type": "account.deleted", **overrides})


def _as_event(**overrides: Any) -> dict[str, Any]:
    return claims(**{"aud": "blog-events", "type": "account.deleted", **overrides})


BAD_EVENT_TOKENS: dict[str, Callable[[], str | None]] = {
    "HS256": lambda: jwt.encode(_as_event(), "s" * 32, algorithm="HS256", headers={"kid": "k1"}),
    "RS512": lambda: jwt.encode(_as_event(), KEY_1, algorithm="RS512", headers={"kid": "k1"}),
    "别的私钥": lambda: sign(OTHER_KEY, "k1", aud="blog-events", type="account.deleted"),
    "签发方错": lambda: _event(iss="https://evil.example.test"),
    "受众 curryxu": lambda: _event(aud="curryxu"),
    "缺 aud": lambda: _event(aud=...),
    "type 错": lambda: _event(type="account.created"),
    "缺 type": lambda: _event(type=...),
    "过期 31 秒": lambda: _event(exp=int(time.time()) - 31),
    "缺 exp": lambda: _event(exp=...),
    "缺 sub": lambda: _event(sub=...),
    "sub 为空串": lambda: _event(sub=""),
    "无 kid": lambda: sign(KEY_1, None, aud="blog-events", type="account.deleted"),
    "None": lambda: None,
    "abc": lambda: "abc",
}


async def test_注销事件令牌__返回账号编号(verifier: TokenVerifier) -> None:
    assert await verifier.verify_event(_event()) == "1001"


@pytest.mark.parametrize("case", BAD_EVENT_TOKENS)
async def test_拒绝不合格的注销通知__伪造或不合格的令牌(verifier: TokenVerifier, case: str) -> None:
    with pytest.raises(UnauthorizedError) as rejected:
        await verifier.verify_event(BAD_EVENT_TOKENS[case]())
    assert rejected.value.extra == {"code": "unauthenticated"}


async def test_注销事件令牌__过期20秒通过(verifier: TokenVerifier) -> None:
    assert await verifier.verify_event(_event(exp=int(time.time()) - 20)) == "1001"


async def test_注销事件令牌__不写认证日志(
    verifier: TokenVerifier, endpoint: KeyEndpoint, caplog: pytest.LogCaptureFixture
) -> None:
    caplog.set_level(logging.DEBUG, logger="app.core.auth")
    for token in (None, _event(exp=int(time.time()) - 31), sign(KEY_2, "k2")):
        with pytest.raises(UnauthorizedError):
            await verifier.verify_event(token)
    assert [r for r in caplog.records if r.name == "app.core.auth"] == []

    endpoint.respond = _timeout
    cold = TokenVerifier(ISSUER, httpx.AsyncClient(transport=httpx.MockTransport(endpoint)))
    with pytest.raises(ServiceUnavailableError) as unavailable:
        await cold.verify_event(_event())
    assert unavailable.value.extra == {"code": "auth_unavailable"}
    # the fetch warning is about the key endpoint, not about any notice
    messages = [r.getMessage() for r in caplog.records if r.name == "app.core.auth"]
    assert messages == ["public keys not fetched (ConnectTimeout)"]


async def test_应用启动时建校验器关闭时释放连接() -> None:
    settings = Settings(
        app_env="local",
        database_url="postgresql+psycopg://x:x@127.0.0.1:1/x",
        auth_service_url="http://localhost:5174",
    )
    app = create_app(settings)

    async with app.router.lifespan_context(app):
        verifier = app.state.token_verifier
        assert isinstance(verifier, TokenVerifier)
        assert verifier.service_url == "http://localhost:5174"
        assert not verifier.http.is_closed

    assert verifier.http.is_closed


def test_权限不足用403() -> None:
    assert ForbiddenError("x").status_code == 403

from __future__ import annotations

import base64
import json
from collections.abc import Callable
from typing import Any

import jwt
import pytest
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from tests.fakes import FakeClock
from tests.integration.helpers import Api

REGISTER_ENDPOINT = "/api/v1/auth/register"
SEND_CODE_ENDPOINT = "/api/v1/auth/email/send-code"
LOGIN_ENDPOINT = "/api/v1/auth/login"
REFRESH_ENDPOINT = "/api/v1/auth/refresh"
LOGOUT_ENDPOINT = "/api/v1/auth/logout"
ME_ENDPOINT = "/api/v1/users/me"


# ---------------------------------------------------------------------------
# Fixtures
# ---------------------------------------------------------------------------


@pytest.fixture
async def app(make_app: Callable[..., Any]) -> Any:
    """App with deterministic code factory (always returns '123456')."""
    from app.core.auth.deps import get_code_factory

    idx = [0]

    def factory() -> str:
        idx[0] += 1
        return "123456"

    _app = await make_app()
    _app.dependency_overrides[get_code_factory] = lambda: factory
    return _app


@pytest.fixture
def api(app: Any) -> Api:
    return Api(app)


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------


async def _register(api: Api, email: str) -> dict[str, Any]:
    r = await api.post(SEND_CODE_ENDPOINT, json={"email": email, "purpose": "register"})
    assert r.status_code == 200, f"send-code failed: {r.status_code} {r.text}"
    r = await api.post(
        REGISTER_ENDPOINT,
        json={"email": email, "code": "123456", "password": "abc12345"},
    )
    assert r.status_code == 201, f"register failed: {r.status_code} {r.text}"
    return r.json()  # type: ignore[no-any-return]


async def _login(api: Api, email: str) -> dict[str, Any]:
    r = await api.post(LOGIN_ENDPOINT, json={"email": email, "password": "abc12345"})
    assert r.status_code == 200, f"login failed: {r.status_code} {r.text}"
    return r.json()  # type: ignore[no-any-return]


# ---------------------------------------------------------------------------
# 令牌与续期接口
# ---------------------------------------------------------------------------


async def test_令牌与续期接口__续期成功(api: Api) -> None:
    await _register(api, "alice@example.com")
    login_data = await _login(api, "alice@example.com")
    refresh_token = login_data["refreshToken"]

    r = await api.post(REFRESH_ENDPOINT, json={"refreshToken": refresh_token})
    assert r.status_code == 201
    body = r.json()
    assert "accessToken" in body
    assert "refreshToken" in body
    assert "no-store" in r.headers.get("cache-control", "")

    # New access token works for /users/me
    r2 = await api.get(ME_ENDPOINT, token=body["accessToken"])
    assert r2.status_code == 200


async def test_令牌与续期接口__刷新令牌已过期或被篡改(api: Api, clock: FakeClock) -> None:
    await _register(api, "alice@example.com")
    login_data = await _login(api, "alice@example.com")
    refresh_token = login_data["refreshToken"]

    # Advance clock past 30 days (refresh TTL = 2592000 s = 30 days)
    clock.advance(30 * 86400 + 1)

    r = await api.post(REFRESH_ENDPOINT, json={"refreshToken": refresh_token})
    assert r.status_code == 401
    assert r.json()["message"] == "refresh token 已过期，请重新登录"

    # Tamper: flip one character in the middle of the token
    mid = len(refresh_token) // 2
    ch = refresh_token[mid]
    replacement = "b" if ch != "b" else "a"
    tampered = refresh_token[:mid] + replacement + refresh_token[mid + 1 :]

    r2 = await api.post(REFRESH_ENDPOINT, json={"refreshToken": tampered})
    assert r2.status_code == 401
    assert r2.json()["message"] == "refresh token 已过期，请重新登录"


async def test_令牌与续期接口__访问令牌不能用来续期(api: Api) -> None:
    await _register(api, "alice@example.com")
    login_data = await _login(api, "alice@example.com")
    access_token = login_data["accessToken"]

    r = await api.post(REFRESH_ENDPOINT, json={"refreshToken": access_token})
    assert r.status_code == 401
    assert r.json()["message"] == "refresh token 已过期，请重新登录"


async def test_令牌与续期接口__令牌载荷与有效期(api: Api) -> None:
    await _register(api, "alice@example.com")
    login_data = await _login(api, "alice@example.com")
    access_token = login_data["accessToken"]
    refresh_token = login_data["refreshToken"]

    # Decode without signature verification to inspect raw payload
    access_payload = jwt.decode(access_token, options={"verify_signature": False})
    refresh_payload = jwt.decode(refresh_token, options={"verify_signature": False})

    assert set(access_payload.keys()) == {"sub", "iat", "exp"}
    assert set(refresh_payload.keys()) == {"sub", "iat", "exp"}
    assert access_payload["exp"] - access_payload["iat"] == 7200
    assert refresh_payload["exp"] - refresh_payload["iat"] == 2592000


# ---------------------------------------------------------------------------
# 退出接口
# ---------------------------------------------------------------------------


async def test_退出接口__未带令牌退出(api: Api) -> None:
    r = await api.post(LOGOUT_ENDPOINT)
    assert r.status_code == 200
    assert r.json() == {"success": True}


async def test_退出接口__退出不使令牌失效(api: Api) -> None:
    await _register(api, "alice@example.com")
    login_data = await _login(api, "alice@example.com")
    access_token = login_data["accessToken"]

    r = await api.post(LOGOUT_ENDPOINT)
    assert r.status_code == 200

    # Same access token still works after logout
    r2 = await api.get(ME_ENDPOINT, token=access_token)
    assert r2.status_code == 200


# ---------------------------------------------------------------------------
# 当前用户接口
# ---------------------------------------------------------------------------


async def test_当前用户接口__读取自己的资料(api: Api) -> None:
    await _register(api, "alice@example.com")
    await _register(api, "bob@example.com")
    alice_login = await _login(api, "alice@example.com")
    bob_login = await _login(api, "bob@example.com")
    alice_token = alice_login["accessToken"]
    bob_id = bob_login["user"]["id"]

    r = await api.get(ME_ENDPOINT, token=alice_token)
    assert r.status_code == 200
    body = r.json()
    # Exactly these keys and no more
    assert set(body.keys()) == {"id", "nickname", "avatarUrl", "timezone", "createdAt"}
    assert body["nickname"] == "alice"
    assert body["timezone"] == "Asia/Shanghai"
    text = r.text
    # Does not leak bob's data or any email
    assert bob_id not in text
    assert "bob" not in text
    assert "@example.com" not in text


async def test_当前用户接口__缺少令牌(api: Api) -> None:
    r = await api.get(ME_ENDPOINT)
    assert r.status_code == 401
    assert r.json()["message"] == "缺少 Authorization header"


async def test_当前用户接口__令牌过期被篡改或是刷新令牌(api: Api, clock: FakeClock) -> None:
    await _register(api, "alice@example.com")
    login_data = await _login(api, "alice@example.com")
    access_token = login_data["accessToken"]
    refresh_token = login_data["refreshToken"]

    # 1. Expired access token
    clock.advance(7201)
    r = await api.get(ME_ENDPOINT, token=access_token)
    assert r.status_code == 401
    assert r.json()["message"] == "token 无效或已过期"

    # 2. Tampered access token
    mid = len(access_token) // 2
    ch = access_token[mid]
    replacement = "b" if ch != "b" else "a"
    tampered = access_token[:mid] + replacement + access_token[mid + 1 :]
    r2 = await api.get(ME_ENDPOINT, token=tampered)
    assert r2.status_code == 401
    assert r2.json()["message"] == "token 无效或已过期"

    # 3. Refresh token used as access
    r3 = await api.get(ME_ENDPOINT, token=refresh_token)
    assert r3.status_code == 401
    assert r3.json()["message"] == "token 无效或已过期"


async def test_当前用户接口__账号状态不可用(api: Api, db_session: AsyncSession) -> None:
    await _register(api, "alice@example.com")
    login_data = await _login(api, "alice@example.com")
    access_token = login_data["accessToken"]

    # Directly set alice's status to 2 (inactive)
    await db_session.execute(text("UPDATE users SET status = 2 WHERE email = 'alice@example.com'"))
    await db_session.commit()

    r = await api.get(ME_ENDPOINT, token=access_token)
    assert r.status_code == 401


async def test_当前用户接口__带登录态的响应不被缓存(api: Api) -> None:
    await _register(api, "alice@example.com")
    login_data = await _login(api, "alice@example.com")
    access_token = login_data["accessToken"]

    r = await api.get(ME_ENDPOINT, token=access_token)
    assert r.status_code == 200
    assert "no-store" in r.headers.get("cache-control", "")


@pytest.mark.parametrize(
    "case",
    [
        "basic_abc",
        "bearer_no_token",
        "bearer_5000_chars",
        "alg_none",
        "refresh_signed_as_access",
        "non_uuid_sub",
    ],
)
async def test_当前用户接口__畸形令牌一律401(
    api: Api, app: Any, case: str, clock: FakeClock
) -> None:
    keys = app.state.auth_keys
    iat = int(clock.now().timestamp())

    if case == "basic_abc":
        auth_header = "Basic abc"
    elif case == "bearer_no_token":
        auth_header = "Bearer"
    elif case == "bearer_5000_chars":
        auth_header = "Bearer " + "x" * 5000
    elif case == "alg_none":
        hdr = (
            base64.urlsafe_b64encode(json.dumps({"alg": "none", "typ": "JWT"}).encode())
            .rstrip(b"=")
            .decode()
        )
        pay = (
            base64.urlsafe_b64encode(
                json.dumps(
                    {
                        "sub": "12345678-1234-5678-1234-567812345678",
                        "iat": iat,
                        "exp": iat + 7200,
                    }
                ).encode()
            )
            .rstrip(b"=")
            .decode()
        )
        auth_header = f"Bearer {hdr}.{pay}."
    elif case == "refresh_signed_as_access":
        token = jwt.encode(
            {"sub": "12345678-1234-5678-1234-567812345678", "iat": iat, "exp": iat + 7200},
            keys.refresh,
            algorithm="HS256",
        )
        auth_header = f"Bearer {token}"
    else:  # non_uuid_sub
        token = jwt.encode(
            {"sub": "not-a-uuid", "iat": iat, "exp": iat + 7200},
            keys.access,
            algorithm="HS256",
        )
        auth_header = f"Bearer {token}"

    r = await api.get(ME_ENDPOINT, headers={"authorization": auth_header})
    assert r.status_code == 401, f"Expected 401 for case={case!r}, got {r.status_code}: {r.text}"


# ---------------------------------------------------------------------------
# 密码存储 — 响应里没有密码与哈希（登录与当前用户）
# ---------------------------------------------------------------------------


async def test_当前用户接口__签名有效但exp不是数字一律401(
    api: Api, app: Any, clock: FakeClock
) -> None:
    """签名正确但 exp/iat 不是数字时，/users/me 和 /auth/refresh 均应返回 401。"""
    keys = app.state.auth_keys
    iat = int(clock.now().timestamp())
    sub = "12345678-1234-5678-1234-567812345678"

    # Access token with exp="abc" (string), signed with the real access key.
    # Before the fix, int("abc") raises ValueError → unhandled → 500.
    access_token = jwt.encode(
        {"sub": sub, "iat": iat, "exp": "abc"},
        keys.access,
        algorithm="HS256",
    )
    r = await api.get(ME_ENDPOINT, token=access_token)
    assert r.status_code == 401, f"Expected 401, got {r.status_code}: {r.text}"
    assert r.json()["message"] == "token 无效或已过期"

    # Refresh token with exp="abc", signed with the real refresh key.
    refresh_token = jwt.encode(
        {"sub": sub, "iat": iat, "exp": "abc"},
        keys.refresh,
        algorithm="HS256",
    )
    r2 = await api.post(REFRESH_ENDPOINT, json={"refreshToken": refresh_token})
    assert r2.status_code == 401, f"Expected 401, got {r2.status_code}: {r2.text}"
    assert r2.json()["message"] == "refresh token 已过期，请重新登录"


async def test_密码存储__响应里没有密码与哈希_登录与当前用户(
    api: Api, db_session: AsyncSession
) -> None:
    await _register(api, "alice@example.com")

    # Fetch the stored password_hash directly from the DB
    result = await db_session.execute(
        text("SELECT password_hash FROM users WHERE email = 'alice@example.com'")
    )
    password_hash = result.scalar_one()

    login_resp = await api.post(
        LOGIN_ENDPOINT, json={"email": "alice@example.com", "password": "abc12345"}
    )
    assert login_resp.status_code == 200

    access_token = login_resp.json()["accessToken"]
    me_resp = await api.get(ME_ENDPOINT, token=access_token)
    assert me_resp.status_code == 200

    # Neither the plaintext password nor the hash must appear in either response
    assert "abc12345" not in login_resp.text
    assert password_hash not in login_resp.text
    assert "abc12345" not in me_resp.text
    assert password_hash not in me_resp.text

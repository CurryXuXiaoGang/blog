from __future__ import annotations

from collections.abc import Callable
from typing import Any

import pytest
from sqlalchemy import text
from sqlalchemy.exc import OperationalError
from sqlalchemy.ext.asyncio import AsyncSession

from tests.fakes import FakeClock
from tests.integration.helpers import Api

ENDPOINT = "/api/v1/auth/login"
REGISTER_ENDPOINT = "/api/v1/auth/register"
SEND_CODE_ENDPOINT = "/api/v1/auth/email/send-code"


# ---------------------------------------------------------------------------
# Fixtures
# ---------------------------------------------------------------------------


@pytest.fixture
async def app(make_app: Callable[..., Any]) -> Any:
    """App with deterministic code factory (same approach as test_register.py)."""
    from app.core.auth.deps import get_code_factory

    sequence: list[str] = ["123456"]
    idx = [0]

    def factory() -> str:
        code = sequence[idx[0] % len(sequence)]
        idx[0] += 1
        return code

    _app = await make_app()
    _app.dependency_overrides[get_code_factory] = lambda: factory
    return _app


@pytest.fixture
def api(app: Any) -> Api:
    return Api(app)


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------


async def _register_alice(api: Api) -> None:
    """Register alice@example.com with password abc12345 via the API."""
    r = await api.post(
        SEND_CODE_ENDPOINT, json={"email": "alice@example.com", "purpose": "register"}
    )
    assert r.status_code == 200, f"send-code failed: {r.status_code} {r.text}"
    r = await api.post(
        REGISTER_ENDPOINT,
        json={"email": "alice@example.com", "code": "123456", "password": "abc12345"},
    )
    assert r.status_code == 201, f"register failed: {r.status_code} {r.text}"


# ---------------------------------------------------------------------------
# 注册接口 — register response no-store (ruling R10, not a spec Scenario)
# ---------------------------------------------------------------------------


async def test_register__含令牌的响应带no_store(api: Api) -> None:
    await _register_alice(api)
    # We already got the register response implicitly; redo it via a fresh email
    r = await api.post(SEND_CODE_ENDPOINT, json={"email": "bob@example.com", "purpose": "register"})
    assert r.status_code == 200
    r = await api.post(
        REGISTER_ENDPOINT,
        json={"email": "bob@example.com", "code": "123456", "password": "abc12345"},
    )
    assert r.status_code == 201
    assert "no-store" in r.headers.get("cache-control", "")


# ---------------------------------------------------------------------------
# 注册接口 — verification-code failure leaves no account; subsequent login 401
# ---------------------------------------------------------------------------


async def test_注册接口__验证码错误时不创建账号_随后登录得到401(api: Api) -> None:
    r = await api.post(
        SEND_CODE_ENDPOINT, json={"email": "alice@example.com", "purpose": "register"}
    )
    assert r.status_code == 200
    r = await api.post(
        REGISTER_ENDPOINT,
        json={"email": "alice@example.com", "code": "000000", "password": "abc12345"},
    )
    assert r.status_code == 400

    # Account was never created — login must return 401, not 200
    r = await api.post(ENDPOINT, json={"email": "alice@example.com", "password": "abc12345"})
    assert r.status_code == 401


# ---------------------------------------------------------------------------
# 登录接口
# ---------------------------------------------------------------------------


async def test_登录接口__登录成功(api: Api) -> None:
    await _register_alice(api)
    r = await api.post(ENDPOINT, json={"email": "alice@example.com", "password": "abc12345"})
    assert r.status_code == 200
    body = r.json()
    assert body["isNew"] is False
    assert body["user"]["nickname"] == "alice"
    assert set(body["user"].keys()) == {"id", "nickname", "avatarUrl", "timezone"}


async def test_登录接口__邮箱大小写与空格不影响登录(api: Api) -> None:
    await _register_alice(api)
    r = await api.post(ENDPOINT, json={"email": "  ALICE@Example.com ", "password": "abc12345"})
    assert r.status_code == 200


async def test_登录接口__含令牌的响应不被缓存(api: Api) -> None:
    await _register_alice(api)
    r = await api.post(ENDPOINT, json={"email": "alice@example.com", "password": "abc12345"})
    assert r.status_code == 200
    assert "no-store" in r.headers.get("cache-control", "")


# ---------------------------------------------------------------------------
# 登录失败响应统一
# ---------------------------------------------------------------------------


async def test_登录失败响应统一__密码错误(api: Api) -> None:
    await _register_alice(api)
    r = await api.post(ENDPOINT, json={"email": "alice@example.com", "password": "wrong12345"})
    assert r.status_code == 401
    assert r.json()["message"] == "邮箱或密码错误"


async def test_登录失败响应统一__邮箱未注册(api: Api) -> None:
    r = await api.post(ENDPOINT, json={"email": "nobody@example.com", "password": "abc12345"})
    assert r.status_code == 401
    body = r.json()
    assert body["message"] == "邮箱或密码错误"
    # Exact same body structure as wrong-password case
    assert body["status"] == 401
    assert body["statusCode"] == 401
    assert body["error"] == "Unauthorized"
    assert body["title"] == "Unauthorized"
    assert body["detail"] == "邮箱或密码错误"


async def test_登录失败响应统一__邮箱格式不合法(api: Api) -> None:
    r = await api.post(ENDPOINT, json={"email": "alice@", "password": "abc12345"})
    assert r.status_code == 401
    body = r.json()
    assert body["message"] == "邮箱或密码错误"
    assert body["status"] == 401
    assert body["statusCode"] == 401
    assert body["error"] == "Unauthorized"
    assert body["title"] == "Unauthorized"
    assert body["detail"] == "邮箱或密码错误"


async def test_登录失败响应统一__账号不可用(api: Api, db_session: AsyncSession) -> None:
    await _register_alice(api)
    # Directly set alice's status to 2 (inactive)
    await db_session.execute(text("UPDATE users SET status = 2 WHERE email = 'alice@example.com'"))
    await db_session.commit()

    r = await api.post(ENDPOINT, json={"email": "alice@example.com", "password": "abc12345"})
    assert r.status_code == 401
    body = r.json()
    assert body["message"] == "邮箱或密码错误"
    assert body["status"] == 401
    assert body["statusCode"] == 401
    assert body["error"] == "Unauthorized"
    assert body["title"] == "Unauthorized"
    assert body["detail"] == "邮箱或密码错误"
    assert "accessToken" not in body


# ---------------------------------------------------------------------------
# 登录失败锁定
# ---------------------------------------------------------------------------


async def test_登录失败锁定__第五次失败后被锁定(api: Api, clock: FakeClock) -> None:
    await _register_alice(api)

    # 5 consecutive wrong passwords → each returns 401
    for _ in range(5):
        r = await api.post(ENDPOINT, json={"email": "alice@example.com", "password": "wrong12345"})
        assert r.status_code == 401, f"Expected 401 but got {r.status_code}: {r.text}"

    # 6th attempt with correct password → account is locked → 429
    r = await api.post(ENDPOINT, json={"email": "alice@example.com", "password": "abc12345"})
    assert r.status_code == 429
    body = r.json()
    assert body["message"] == "登录失败次数过多，账号已临时锁定，请 15 分钟后再试"
    assert 895 <= body["retryAfterSeconds"] <= 900


async def test_登录失败锁定__锁定到期后恢复(api: Api, clock: FakeClock) -> None:
    await _register_alice(api)

    # Trigger lockout
    for _ in range(5):
        r = await api.post(ENDPOINT, json={"email": "alice@example.com", "password": "wrong12345"})
        assert r.status_code == 401

    # Still locked immediately after
    r = await api.post(ENDPOINT, json={"email": "alice@example.com", "password": "abc12345"})
    assert r.status_code == 429

    # Advance clock past 900-second lock
    clock.advance(901)

    # Lock expired — correct password → 200
    r = await api.post(ENDPOINT, json={"email": "alice@example.com", "password": "abc12345"})
    assert r.status_code == 200


async def test_登录失败锁定__登录成功使失败次数清零(api: Api) -> None:
    await _register_alice(api)

    # 4 wrong passwords
    for _ in range(4):
        r = await api.post(ENDPOINT, json={"email": "alice@example.com", "password": "wrong12345"})
        assert r.status_code == 401

    # Correct password → 200 (clears the 4 failures)
    r = await api.post(ENDPOINT, json={"email": "alice@example.com", "password": "abc12345"})
    assert r.status_code == 200

    # 4 more wrong passwords (counter starts fresh — would need 5 to lock)
    for _ in range(4):
        r = await api.post(ENDPOINT, json={"email": "alice@example.com", "password": "wrong12345"})
        assert r.status_code == 401

    # Correct password on 5th total attempt → still 200 (counter was reset after first success)
    r = await api.post(ENDPOINT, json={"email": "alice@example.com", "password": "abc12345"})
    assert r.status_code == 200


# ---------------------------------------------------------------------------
# 登录接口 — no registration password rules applied
# ---------------------------------------------------------------------------


async def test_登录接口__登录不套用注册的密码规则(api: Api) -> None:
    await _register_alice(api)

    # 100-char wrong password: > 64 chars violates register rule but NOT login's max_length=256
    # → 401 "邮箱或密码错误", NOT 400
    wrong_100 = "a" * 97 + "123"  # 100 chars, has digits and letters
    r = await api.post(ENDPOINT, json={"email": "alice@example.com", "password": wrong_100})
    assert r.status_code == 401
    assert r.json()["message"] == "邮箱或密码错误"

    # 300-char password: > 256 → Pydantic rejects with 400, message is a list
    wrong_300 = "a" * 297 + "123"  # 300 chars
    r = await api.post(ENDPOINT, json={"email": "alice@example.com", "password": wrong_300})
    assert r.status_code == 400
    assert isinstance(r.json()["message"], list)


# ---------------------------------------------------------------------------
# 复核 — 接口来源限流 (via login endpoint)
# ---------------------------------------------------------------------------


async def test_接口来源限流__超出限额_登录接口复核(
    api: Api, db_session: AsyncSession, monkeypatch: pytest.MonkeyPatch
) -> None:
    await _register_alice(api)

    from app.core.auth.passwords import PasswordHasher

    verify_call_count = [0]
    original_verify = PasswordHasher.verify

    async def counting_verify(self: Any, password: str, stored_hash: str) -> bool:
        verify_call_count[0] += 1
        return await original_verify(self, password, stored_hash)

    monkeypatch.setattr(PasswordHasher, "verify", counting_verify)

    SOURCE = "203.0.113.7"

    # 10 requests for unregistered emails from fixed source → 401 each
    for i in range(10):
        r = await api.post(
            ENDPOINT,
            json={"email": f"ghost{i}@example.com", "password": "abc12345"},
            source=SOURCE,
        )
        assert r.status_code == 401, f"Request {i + 1} expected 401, got {r.status_code}"

    # 11th request (alice's email, wrong password) from same source → 429 (rate limited)
    r = await api.post(
        ENDPOINT,
        json={"email": "alice@example.com", "password": "wrong12345"},
        source=SOURCE,
    )
    assert r.status_code == 429
    body = r.json()
    assert body["message"] == "操作太频繁，请稍后再试"
    retry = body["retryAfterSeconds"]
    assert isinstance(retry, int)
    assert 1 <= retry <= 60
    assert r.headers.get("retry-after") == str(retry)

    # Alice's failed_login_count must still be 0 (service never ran for the 11th request)
    result = await db_session.execute(
        text("SELECT failed_login_count FROM users WHERE email = 'alice@example.com'")
    )
    assert result.scalar_one() == 0

    # PasswordHasher.verify was never called (unknown emails → burn; 11th → rate limited)
    assert verify_call_count[0] == 0


# ---------------------------------------------------------------------------
# 复核 — 接口错误格式 (via login endpoint)
# ---------------------------------------------------------------------------


async def test_接口错误格式__业务错误_登录接口复核(api: Api) -> None:
    await _register_alice(api)
    r = await api.post(ENDPOINT, json={"email": "alice@example.com", "password": "wrong12345"})
    assert r.status_code == 401
    assert r.headers.get("content-type", "").startswith("application/problem+json")
    body = r.json()
    assert body["status"] == 401
    assert body["statusCode"] == 401
    assert body["title"] == "Unauthorized"
    assert body["error"] == "Unauthorized"
    assert body["message"] == "邮箱或密码错误"
    assert body["detail"] == "邮箱或密码错误"


async def test_接口错误格式__限流错误带重试秒数_登录接口复核(api: Api) -> None:
    SOURCE = "198.51.100.42"

    # Exhaust rate limit: 10 requests then trigger on the 11th
    for i in range(10):
        await api.post(
            ENDPOINT,
            json={"email": f"ghost{i}@example.com", "password": "abc12345"},
            source=SOURCE,
        )

    r = await api.post(
        ENDPOINT,
        json={"email": "nobody@example.com", "password": "abc12345"},
        source=SOURCE,
    )
    assert r.status_code == 429
    body = r.json()
    assert isinstance(body["retryAfterSeconds"], int)
    assert body["retryAfterSeconds"] >= 1


async def test_接口错误格式__未预期的服务端错误_登录接口复核(
    api: Api, monkeypatch: pytest.MonkeyPatch
) -> None:
    from sqlalchemy.ext.asyncio import AsyncSession as _AsyncSession

    from app.core.auth.models import User
    from app.core.auth.repositories import UserRepository

    async def raising_find_by_email(session: _AsyncSession, email: str) -> User | None:
        raise OperationalError(
            "SELECT 1 FROM users",
            {},
            Exception("connection to host db.internal closed"),
        )

    monkeypatch.setattr(UserRepository, "find_by_email", staticmethod(raising_find_by_email))

    r = await api.post(ENDPOINT, json={"email": "alice@example.com", "password": "abc12345"})
    assert r.status_code == 500
    body = r.json()
    assert body["message"] == "Internal server error"

    # No sensitive information exposed in body or headers
    assert "SELECT" not in r.text
    assert "db.internal" not in r.text
    assert "Traceback" not in r.text
    assert "SELECT" not in str(dict(r.headers))
    assert "db.internal" not in str(dict(r.headers))

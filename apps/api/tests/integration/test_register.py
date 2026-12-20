from __future__ import annotations

import asyncio
from collections.abc import Callable
from typing import Any

import pytest
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from tests.fakes import FakeClock, FakeEmailSender
from tests.integration.helpers import Api

ENDPOINT = "/api/v1/auth/register"
SEND_CODE_ENDPOINT = "/api/v1/auth/email/send-code"


# ---------------------------------------------------------------------------
# Fixtures
# ---------------------------------------------------------------------------


@pytest.fixture
async def app(make_app: Callable[..., Any]) -> Any:
    """App with deterministic code factory.

    The sequence list is exposed as ``app._test_code_sequence`` so that individual
    tests can mutate it before making requests.  The default sequence is ["123456"].
    """
    from app.core.auth.deps import get_code_factory

    sequence: list[str] = ["123456"]
    idx = [0]

    def factory() -> str:
        code = sequence[idx[0] % len(sequence)]
        idx[0] += 1
        return code

    _app = await make_app()
    _app.dependency_overrides[get_code_factory] = lambda: factory
    _app._test_code_sequence = sequence
    _app._test_code_idx = idx
    return _app


@pytest.fixture
def api(app: Any) -> Api:
    return Api(app)


async def request_code(api: Api, email: str = "alice@example.com") -> None:
    r = await api.post(SEND_CODE_ENDPOINT, json={"email": email, "purpose": "register"})
    assert r.status_code == 200, f"send-code failed: {r.status_code} {r.text}"


# ---------------------------------------------------------------------------
# 注册接口
# ---------------------------------------------------------------------------


async def test_注册接口__注册成功(api: Api) -> None:
    await request_code(api)
    r = await api.post(
        ENDPOINT,
        json={"email": "alice@example.com", "code": "123456", "password": "abc12345"},
    )
    assert r.status_code == 201
    body = r.json()
    assert "accessToken" in body
    assert "refreshToken" in body
    assert body["isNew"] is True
    assert body["user"]["nickname"] == "alice"
    assert set(body["user"].keys()) == {"id", "nickname", "avatarUrl", "timezone"}


async def test_注册接口__验证码错误时不创建账号(api: Api, db_session: AsyncSession) -> None:
    await request_code(api)
    r = await api.post(
        ENDPOINT,
        json={"email": "alice@example.com", "code": "000000", "password": "abc12345"},
    )
    assert r.status_code == 400
    assert r.json()["message"] == "验证码错误或已过期"
    result = await db_session.execute(
        text("SELECT COUNT(*) FROM users WHERE email = 'alice@example.com'")
    )
    assert result.scalar_one() == 0


async def test_注册接口__邮箱格式错误(api: Api, db_session: AsyncSession) -> None:
    r = await api.post(
        ENDPOINT,
        json={"email": "alice@", "code": "123456", "password": "abc12345"},
    )
    assert r.status_code == 400
    assert r.json()["message"] == "邮箱格式不正确"
    result = await db_session.execute(text("SELECT COUNT(*) FROM users"))
    assert result.scalar_one() == 0


async def test_注册接口__并发注册只创建一个账号(api: Api, db_session: AsyncSession) -> None:
    for run in range(3):
        email = f"concurrent{run}@example.com"
        await request_code(api, email)

        results = await asyncio.gather(
            api.post(ENDPOINT, json={"email": email, "code": "123456", "password": "abc12345"}),
            api.post(ENDPOINT, json={"email": email, "code": "123456", "password": "abc12345"}),
        )
        status_codes = {r.status_code for r in results}
        assert 201 in status_codes, (
            f"Run {run}: one concurrent request must succeed. "
            f"Got {[r.status_code for r in results]}"
        )
        assert status_codes - {201} <= {400, 409}, (
            f"Run {run}: unexpected status codes: {status_codes}"
        )

        result = await db_session.execute(
            text("SELECT COUNT(*) FROM users WHERE email = :email"),
            {"email": email},
        )
        assert result.scalar_one() == 1, f"Run {run}: expected exactly one user row for {email}"


# ---------------------------------------------------------------------------
# 密码规则
# ---------------------------------------------------------------------------


async def test_密码规则__密码过短(api: Api, db_session: AsyncSession) -> None:
    await request_code(api)
    r = await api.post(
        ENDPOINT,
        json={"email": "alice@example.com", "code": "123456", "password": "abc1234"},
    )
    assert r.status_code == 400
    assert r.json()["message"] == "密码至少需要 8 位"
    result = await db_session.execute(text("SELECT COUNT(*) FROM users"))
    assert result.scalar_one() == 0


async def test_密码规则__密码缺少数字(api: Api, db_session: AsyncSession) -> None:
    await request_code(api)
    r = await api.post(
        ENDPOINT,
        json={"email": "alice@example.com", "code": "123456", "password": "abcdefgh"},
    )
    assert r.status_code == 400
    assert r.json()["message"] == "密码需要同时包含字母和数字"
    result = await db_session.execute(text("SELECT COUNT(*) FROM users"))
    assert result.scalar_one() == 0


async def test_密码规则__密码超过_64_位(api: Api, db_session: AsyncSession) -> None:
    await request_code(api)
    r = await api.post(
        ENDPOINT,
        json={"email": "alice@example.com", "code": "123456", "password": "a1" + "b" * 63},
    )
    assert r.status_code == 400
    assert r.json()["message"] == "密码最多 64 位"
    result = await db_session.execute(text("SELECT COUNT(*) FROM users"))
    assert result.scalar_one() == 0


async def test_密码规则__密码不合格时不消耗验证码(api: Api) -> None:
    await request_code(api)
    # First attempt with bad password — must NOT consume the code
    r1 = await api.post(
        ENDPOINT,
        json={"email": "alice@example.com", "code": "123456", "password": "abc1234"},
    )
    assert r1.status_code == 400

    # Second attempt with same code and valid password — must succeed
    r2 = await api.post(
        ENDPOINT,
        json={"email": "alice@example.com", "code": "123456", "password": "abc12345"},
    )
    assert r2.status_code == 201


# ---------------------------------------------------------------------------
# 密码存储
# ---------------------------------------------------------------------------


async def test_密码存储__账号库里没有明文密码(api: Api, db_session: AsyncSession) -> None:
    await request_code(api, "alice@example.com")
    r = await api.post(
        ENDPOINT,
        json={"email": "alice@example.com", "code": "123456", "password": "abc12345"},
    )
    assert r.status_code == 201

    await request_code(api, "bob@example.com")
    r = await api.post(
        ENDPOINT,
        json={"email": "bob@example.com", "code": "123456", "password": "abc12345"},
    )
    assert r.status_code == 201

    result = await db_session.execute(
        text("SELECT password_hash FROM users WHERE email = 'alice@example.com'")
    )
    alice_hash = result.scalar_one()

    result = await db_session.execute(
        text("SELECT password_hash FROM users WHERE email = 'bob@example.com'")
    )
    bob_hash = result.scalar_one()

    assert alice_hash != "abc12345"
    assert bob_hash != "abc12345"
    assert alice_hash != bob_hash
    assert alice_hash.startswith("$argon2id$")
    assert bob_hash.startswith("$argon2id$")


async def test_密码存储__响应里没有密码与哈希(api: Api, db_session: AsyncSession) -> None:
    await request_code(api)
    r = await api.post(
        ENDPOINT,
        json={"email": "alice@example.com", "code": "123456", "password": "abc12345"},
    )
    assert r.status_code == 201

    result = await db_session.execute(
        text("SELECT password_hash FROM users WHERE email = 'alice@example.com'")
    )
    stored_hash = result.scalar_one()

    assert "abc12345" not in r.text
    assert stored_hash not in r.text


# ---------------------------------------------------------------------------
# 验证码校验规则
# ---------------------------------------------------------------------------


async def test_验证码校验规则__验证码已过期(api: Api, clock: FakeClock) -> None:
    await request_code(api)
    clock.advance(11 * 60)  # advance past the 10-minute expiry
    r = await api.post(
        ENDPOINT,
        json={"email": "alice@example.com", "code": "123456", "password": "abc12345"},
    )
    assert r.status_code == 400
    assert r.json()["message"] == "验证码错误或已过期"


async def test_验证码校验规则__验证码不能重复使用(api: Api) -> None:
    await request_code(api)
    r1 = await api.post(
        ENDPOINT,
        json={"email": "alice@example.com", "code": "123456", "password": "abc12345"},
    )
    assert r1.status_code == 201

    # Trying the same code again on the same email must fail
    r2 = await api.post(
        ENDPOINT,
        json={"email": "alice@example.com", "code": "123456", "password": "abc12345"},
    )
    assert r2.status_code == 400


async def test_验证码校验规则__新验证码取代旧验证码(app: Any, clock: FakeClock) -> None:
    # Override the code sequence: first send → "111111", second send → "222222"
    app._test_code_sequence.clear()
    app._test_code_sequence.extend(["111111", "222222"])
    api = Api(app)

    # Issue "111111"
    await request_code(api)

    # Advance past cooldown; issue "222222" — this also marks "111111" as consumed
    clock.advance(61)
    await request_code(api)

    # Old code "111111": latest record is now for "222222"; hash mismatch → 400
    r1 = await api.post(
        ENDPOINT,
        json={"email": "alice@example.com", "code": "111111", "password": "abc12345"},
    )
    assert r1.status_code == 400

    # New code "222222" must work
    r2 = await api.post(
        ENDPOINT,
        json={"email": "alice@example.com", "code": "222222", "password": "abc12345"},
    )
    assert r2.status_code == 201


async def test_验证码校验规则__第五次错误尝试使验证码作废(
    api: Api, db_session: AsyncSession
) -> None:
    await request_code(api)

    # 5 wrong attempts
    for _ in range(5):
        r = await api.post(
            ENDPOINT,
            json={"email": "alice@example.com", "code": "000000", "password": "abc12345"},
        )
        assert r.status_code == 400

    # Correct code must now be rejected (attempts == MAX_ATTEMPTS)
    r = await api.post(
        ENDPOINT,
        json={"email": "alice@example.com", "code": "123456", "password": "abc12345"},
    )
    assert r.status_code == 400
    result = await db_session.execute(text("SELECT COUNT(*) FROM users"))
    assert result.scalar_one() == 0


# ---------------------------------------------------------------------------
# 验证码邮件发送失败
# ---------------------------------------------------------------------------


async def test_验证码邮件发送失败__失败后旧验证码仍有效(
    api: Api, clock: FakeClock, email_sender: FakeEmailSender
) -> None:
    # Issue first code (123456)
    await request_code(api)

    # Advance past cooldown
    clock.advance(70)

    # Second send attempt fails
    email_sender.rejecting = True
    r = await api.post(
        SEND_CODE_ENDPOINT,
        json={"email": "alice@example.com", "purpose": "register"},
    )
    assert r.status_code == 503

    # Old code should still be valid
    email_sender.rejecting = False
    r = await api.post(
        ENDPOINT,
        json={"email": "alice@example.com", "code": "123456", "password": "abc12345"},
    )
    assert r.status_code == 201


# ---------------------------------------------------------------------------
# 大小写不同
# ---------------------------------------------------------------------------


async def test_注册接口__发码与注册的邮箱大小写不同(api: Api, db_session: AsyncSession) -> None:
    # Send code with normalised address
    await request_code(api, "alice@example.com")

    # Register with mixed-case and surrounding spaces
    r = await api.post(
        ENDPOINT,
        json={"email": "  ALICE@Example.com ", "code": "123456", "password": "abc12345"},
    )
    assert r.status_code == 201

    # Stored email must be normalised
    result = await db_session.execute(
        text("SELECT email FROM users WHERE email = 'alice@example.com'")
    )
    assert result.scalar_one() == "alice@example.com"

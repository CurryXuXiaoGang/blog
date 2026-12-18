from __future__ import annotations

import asyncio
from typing import TYPE_CHECKING, Any

from tests.fakes import FakeEmailSender
from tests.integration.helpers import Api, create_user

if TYPE_CHECKING:
    pass

# All requests use the default unique-source behaviour so the 10-per-60s
# source-level rate limit is never triggered by these tests.

ENDPOINT = "/api/v1/auth/email/send-code"


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------


async def _send(api: Api, email: str = "alice@example.com", purpose: str = "register") -> Any:
    return await api.post(ENDPOINT, json={"email": email, "purpose": purpose})


# ---------------------------------------------------------------------------
# 发送验证码接口
# ---------------------------------------------------------------------------


async def test_发送验证码接口__发送成功(api: Api, email_sender: FakeEmailSender) -> None:
    r = await _send(api, email="  Alice@Example.com ")
    assert r.status_code == 200
    body = r.json()
    assert body == {"resendAfterSeconds": 60}

    assert len(email_sender.sent) == 1
    mail = email_sender.sent[0]
    assert mail.to == "alice@example.com"
    assert mail.subject == "【curryxu】验证码"
    import re

    assert re.search(r"\d{6}", mail.body) is not None, "Body must contain 6-digit code"
    assert "10 分钟内有效" in mail.body

    code = email_sender.last_code()
    assert code not in r.text, "Response body must not contain the verification code"


async def test_发送验证码接口__邮箱已注册(api: Api, email_sender: FakeEmailSender) -> None:
    await create_user(api._app.state.session_factory, email="alice@example.com")
    r = await _send(api, email="alice@example.com")
    assert r.status_code == 409
    assert r.json()["message"] == "该邮箱已注册"
    assert email_sender.sent == []


async def test_发送验证码接口__邮箱格式错误(api: Api, email_sender: FakeEmailSender) -> None:
    r = await _send(api, email="alice@")
    assert r.status_code == 400
    assert r.json()["message"] == "邮箱格式不正确"
    assert email_sender.sent == []


async def test_发送验证码接口__不支持的用途(api: Api, email_sender: FakeEmailSender) -> None:
    r = await api.post(ENDPOINT, json={"email": "alice@example.com", "purpose": "reset_password"})
    assert r.status_code == 400
    assert email_sender.sent == []


# ---------------------------------------------------------------------------
# 验证码发送频率限制
# ---------------------------------------------------------------------------


async def test_验证码发送频率限制__冷却期内再次请求(
    api: Api, clock: Any, email_sender: FakeEmailSender
) -> None:
    r1 = await _send(api)
    assert r1.status_code == 200

    clock.advance(20)
    r2 = await _send(api)
    assert r2.status_code == 429
    body = r2.json()
    assert body["message"] == "发送太频繁，请 40 秒后再试"
    assert body["retryAfterSeconds"] == 40
    assert len(email_sender.sent) == 1


async def test_验证码发送频率限制__一小时内第六次请求(
    api: Api, clock: Any, email_sender: FakeEmailSender
) -> None:
    # Send 5 times with 61-second gaps: at t=0, 61, 122, 183, 244
    for _ in range(5):
        r = await _send(api)
        assert r.status_code == 200
        clock.advance(61)

    # Now at t=305 — 5 records in DB, earliest at t=0 (305s ago)
    r6 = await _send(api)
    assert r6.status_code == 429
    body = r6.json()
    assert body["message"] == "该邮箱发送验证码次数过多，请稍后再试"
    assert body["retryAfterSeconds"] == 3295  # 3600 - 305 = 3295
    assert len(email_sender.sent) == 5


async def test_验证码发送频率限制__冷却期结束后可再次发送(
    api: Api, clock: Any, email_sender: FakeEmailSender
) -> None:
    r1 = await _send(api)
    assert r1.status_code == 200

    clock.advance(61)
    r2 = await _send(api)
    assert r2.status_code == 200
    assert len(email_sender.sent) == 2


# ---------------------------------------------------------------------------
# 验证码邮件发送失败
# ---------------------------------------------------------------------------


async def test_验证码邮件发送失败__邮件服务拒绝发送(
    api: Api, email_sender: FakeEmailSender, db_session: Any
) -> None:
    from sqlalchemy import text

    email_sender.rejecting = True
    r = await _send(api, email="fail@example.com")
    assert r.status_code == 503
    assert r.json()["message"] == "邮件发送失败，请稍后重试"

    result = await db_session.execute(
        text("SELECT COUNT(*) FROM auth_verification_codes WHERE email = 'fail@example.com'")
    )
    count = result.scalar_one()
    assert count == 0, "Failed send must not store a verification code row"


async def test_验证码邮件发送失败__失败不占冷却与次数(
    api: Api, clock: Any, email_sender: FakeEmailSender
) -> None:
    # Send 4 successful codes at t=0, 61, 122, 183
    for _ in range(4):
        r = await _send(api)
        assert r.status_code == 200
        clock.advance(61)

    # At t=244 — make next send fail (doesn't count)
    clock.advance(70 - 61)  # advance to t=253 to give 70s since last code at t=183
    email_sender.rejecting = True
    r_fail = await _send(api)
    assert r_fail.status_code == 503

    # Immediately retry with no rejection — should succeed (not 429)
    email_sender.rejecting = False
    r_ok = await _send(api)
    assert r_ok.status_code == 200
    assert len(email_sender.sent) == 5  # 4 + 1 successful


async def test_验证码发送频率限制__并发请求只发一封(
    api: Api, email_sender: FakeEmailSender
) -> None:
    email_sender.delay_seconds = 0.05
    results = await asyncio.gather(
        _send(api, email="concurrent@example.com"),
        _send(api, email="concurrent@example.com"),
    )
    status_codes = sorted(r.status_code for r in results)
    assert status_codes == [200, 429], f"Expected exactly one 200 and one 429, got {status_codes}"
    assert len(email_sender.sent) == 1, f"Expected exactly 1 email, got {len(email_sender.sent)}"


# ---------------------------------------------------------------------------
# 邮箱长度边界
# ---------------------------------------------------------------------------


async def test_发送验证码接口__邮箱长度边界(api: Api, email_sender: FakeEmailSender) -> None:
    # Exactly 254 chars: 64 local + @ + 63.63.61 domain
    email_254 = "a" * 64 + "@" + "b" * 63 + "." + "c" * 63 + "." + "d" * 61
    assert len(email_254) == 254
    r_ok = await _send(api, email=email_254)
    assert r_ok.status_code == 200

    # Exactly 255 chars: 64 local + @ + 63.63.62 domain
    email_255 = "a" * 64 + "@" + "b" * 63 + "." + "c" * 63 + "." + "d" * 62
    assert len(email_255) == 255
    r_fail = await _send(api, email=email_255)
    assert r_fail.status_code == 400
    assert r_fail.json()["message"] == "邮箱格式不正确"

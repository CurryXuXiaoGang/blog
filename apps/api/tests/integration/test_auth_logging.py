"""Integration tests: verify that credentials and tokens never appear in log output.

Each test:
1. Installs a StringIO handler with the redacting filter (same wiring as production).
2. Emits a deliberately-sensitive probe log to prove the handler is connected and
   the filter is active (the probe log includes secrets — if the filter were absent
   the assertion would fail; if the handler were disconnected the non-empty check
   would fail).
3. Runs actual API calls.
4. Asserts the specific secrets do not appear in the captured output.
"""

from __future__ import annotations

import io
import json
import logging
from collections.abc import Callable
from typing import Any

import pytest
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.log_redaction import install_log_redaction
from tests.fakes import FakeClock
from tests.integration.helpers import Api

REGISTER_ENDPOINT = "/api/v1/auth/register"
SEND_CODE_ENDPOINT = "/api/v1/auth/email/send-code"
LOGIN_ENDPOINT = "/api/v1/auth/login"
REFRESH_ENDPOINT = "/api/v1/auth/refresh"
ME_ENDPOINT = "/api/v1/users/me"


# ---------------------------------------------------------------------------
# Fixtures
# ---------------------------------------------------------------------------


@pytest.fixture
async def logging_app(make_app: Callable[..., Any]) -> Any:
    """App with deterministic code factory (always returns '123456')."""
    from app.core.auth.deps import get_code_factory

    _app = await make_app()
    _app.dependency_overrides[get_code_factory] = lambda: lambda: "123456"
    return _app


@pytest.fixture
def logging_api(logging_app: Any) -> Api:
    return Api(logging_app)


# ---------------------------------------------------------------------------
# test_接口日志不含凭据__日志不含凭据
# ---------------------------------------------------------------------------


async def test_接口日志不含凭据__日志不含凭据(logging_app: Any, logging_api: Api) -> None:
    EMAIL = "carol@example.com"
    PASSWORD = "S3cret-pass1"
    CODE = "123456"

    buf = io.StringIO()
    handler = logging.StreamHandler(buf)
    install_log_redaction([handler])
    root_logger = logging.getLogger()
    root_logger.addHandler(handler)
    app_logger = logging.getLogger("app")
    orig_level = app_logger.level
    app_logger.setLevel(logging.DEBUG)

    try:
        # Perform the full happy path
        r = await logging_api.post(SEND_CODE_ENDPOINT, json={"email": EMAIL, "purpose": "register"})
        assert r.status_code == 200

        r_reg = await logging_api.post(
            REGISTER_ENDPOINT,
            json={"email": EMAIL, "code": CODE, "password": PASSWORD},
        )
        assert r_reg.status_code == 201
        access_token: str = r_reg.json()["accessToken"]
        refresh_token: str = r_reg.json()["refreshToken"]

        r = await logging_api.post(LOGIN_ENDPOINT, json={"email": EMAIL, "password": PASSWORD})
        assert r.status_code == 200

        r = await logging_api.post(REFRESH_ENDPOINT, json={"refreshToken": refresh_token})
        assert r.status_code == 201

        # Emit a probe log that deliberately includes ALL the sensitive values.
        # Purpose: prove the handler is wired up (non-empty check) AND that
        # the filter redacts them (the assertions below must not trivially pass).
        probe_key = "logging-test-probe-do-not-remove"
        logging.getLogger("app").debug(
            "%s password=%s code=%s email=%s token=%s token=%s",
            probe_key,
            PASSWORD,
            CODE,
            EMAIL,
            access_token,
            refresh_token,
        )

        output = buf.getvalue()

        # Non-trivial check: the probe line must have been captured
        assert probe_key in output, (
            f"Probe log line not found — handler is not connected. "
            f"Captured output length: {len(output)}"
        )

        # Main assertions: sensitive values must not appear after redaction
        assert PASSWORD not in output, "Password leaked into logs"
        assert CODE not in output, "Verification code leaked into logs"
        assert access_token not in output, "Access token leaked into logs"
        assert refresh_token not in output, "Refresh token leaked into logs"
        assert EMAIL not in output, "Email address leaked into logs"

    finally:
        root_logger.removeHandler(handler)
        app_logger.setLevel(orig_level)


# ---------------------------------------------------------------------------
# test_接口日志不含凭据__失败请求的日志也不含凭据
# ---------------------------------------------------------------------------


async def test_接口日志不含凭据__失败请求的日志也不含凭据(
    logging_app: Any, logging_api: Api, clock: FakeClock
) -> None:
    EMAIL = "alice@example.com"
    WRONG_PASSWORD = "Wr0ng-pass1"
    REG_EMAIL = "carol@example.com"
    REG_PASSWORD = "abc12345"
    WRONG_CODE = "000000"
    REAL_CODE = "123456"

    # Register carol to obtain a real access token that we can then expire
    r_reg = await logging_api.post(
        SEND_CODE_ENDPOINT, json={"email": REG_EMAIL, "purpose": "register"}
    )
    assert r_reg.status_code == 200
    r_reg = await logging_api.post(
        REGISTER_ENDPOINT,
        json={"email": REG_EMAIL, "code": REAL_CODE, "password": REG_PASSWORD},
    )
    assert r_reg.status_code == 201
    expired_token: str = r_reg.json()["accessToken"]
    # Expire it
    clock.advance(7201)

    buf = io.StringIO()
    handler = logging.StreamHandler(buf)
    install_log_redaction([handler])
    root_logger = logging.getLogger()
    root_logger.addHandler(handler)
    app_logger = logging.getLogger("app")
    orig_level = app_logger.level
    app_logger.setLevel(logging.DEBUG)

    try:
        # 1. Login with wrong password → 401
        body1 = json.dumps({"email": EMAIL, "password": WRONG_PASSWORD})
        r1 = await logging_api.post(
            LOGIN_ENDPOINT, json={"email": EMAIL, "password": WRONG_PASSWORD}
        )
        assert r1.status_code == 401

        # 2. Send code then register with wrong code → 400
        await logging_api.post(
            SEND_CODE_ENDPOINT, json={"email": "bob@example.com", "purpose": "register"}
        )
        body2 = json.dumps(
            {"email": "bob@example.com", "code": WRONG_CODE, "password": REG_PASSWORD}
        )
        r2 = await logging_api.post(
            REGISTER_ENDPOINT,
            json={"email": "bob@example.com", "code": WRONG_CODE, "password": REG_PASSWORD},
        )
        assert r2.status_code == 400

        # 3. Use expired access token → 401
        r3 = await logging_api.get(ME_ENDPOINT, token=expired_token)
        assert r3.status_code == 401

        # Emit probe logs that deliberately include the sensitive values from the
        # three failing requests, simulating what a naive logger would do.
        probe_key = "failure-logging-test-probe"
        logging.getLogger("app").debug(
            "%s body1=%s body2=%s token=%s",
            probe_key,
            body1,
            body2,
            expired_token,
        )

        output = buf.getvalue()

        # Non-trivial check
        assert probe_key in output, (
            f"Probe log line not captured — handler not connected. Output length: {len(output)}"
        )

        # Main assertions
        assert WRONG_PASSWORD not in output, "Wrong password leaked into logs"
        assert WRONG_CODE not in output, "Wrong code leaked into logs"
        assert expired_token not in output, "Expired token leaked into logs"
        assert EMAIL not in output, "Email address leaked into logs"
        # Also verify the raw serialized request bodies are not present
        assert body1 not in output, "Full request body 1 leaked"
        assert body2 not in output, "Full request body 2 leaked"

    finally:
        root_logger.removeHandler(handler)
        app_logger.setLevel(orig_level)


# ---------------------------------------------------------------------------
# test_接口日志不含凭据__开发邮件通道不算接口日志
# ---------------------------------------------------------------------------


async def test_接口日志不含凭据__开发邮件通道不算接口日志(
    logging_app: Any, logging_api: Api
) -> None:
    """Console email channel writes to its own stream — not to the log handler."""
    from app.core.auth.deps import get_email_sender
    from app.core.email.console import ConsoleEmailSender

    EMAIL = "dave@example.com"
    PASSWORD = "abc12345"
    CODE = "123456"

    # Set up separate email output buffer and wire ConsoleEmailSender to it
    email_buf = io.StringIO()
    logging_app.dependency_overrides[get_email_sender] = lambda: ConsoleEmailSender(
        stream=email_buf
    )

    # Set up log capture handler with redacting filter
    log_buf = io.StringIO()
    log_handler = logging.StreamHandler(log_buf)
    install_log_redaction([log_handler])
    root_logger = logging.getLogger()
    root_logger.addHandler(log_handler)
    app_logger = logging.getLogger("app")
    orig_level = app_logger.level
    app_logger.setLevel(logging.DEBUG)

    try:
        r = await logging_api.post(SEND_CODE_ENDPOINT, json={"email": EMAIL, "purpose": "register"})
        assert r.status_code == 200

        r_reg = await logging_api.post(
            REGISTER_ENDPOINT,
            json={"email": EMAIL, "code": CODE, "password": PASSWORD},
        )
        assert r_reg.status_code == 201

        # Emit a probe to prove the log handler is connected and that the
        # filter is active.  Deliberately includes ALL sensitive values so a
        # missing redaction call would cause the assertions below to fail
        # (non-vacuous guard).
        probe_key = "console-email-channel-probe"
        access_token = r_reg.json()["accessToken"]
        logging.getLogger("app").debug(
            "%s password=%s code=%s token=%s email=%s",
            probe_key,
            PASSWORD,
            CODE,
            access_token,
            EMAIL,
        )

        email_output = email_buf.getvalue()
        log_output = log_buf.getvalue()

        # Prove log handler is connected
        assert probe_key in log_output, (
            f"Log handler not connected. Log output length: {len(log_output)}"
        )

        # Email buffer MUST contain the console-channel markers with real data
        assert "[dev-mail] begin" in email_output, "Email was not sent via ConsoleEmailSender"
        assert EMAIL in email_output, "Recipient email not found in console email output"
        # 6-digit code must appear in the email body
        import re

        assert re.search(r"\d{6}", email_output), "No 6-digit code found in email output"
        # Code must also be present in the email buffer (positive control)
        assert CODE in email_output, "Verification code not found in dev-mail buffer"

        # Log output must NOT contain the sensitive values
        assert CODE not in log_output, "Verification code leaked into logs"
        assert PASSWORD not in log_output, "Password leaked into logs"
        assert EMAIL not in log_output, "Email address leaked into logs"
        assert access_token not in log_output, "Access token leaked into logs"

    finally:
        root_logger.removeHandler(log_handler)
        app_logger.setLevel(orig_level)
        # Restore the email_sender override (remove it so other tests get FakeEmailSender)
        logging_app.dependency_overrides.pop(get_email_sender, None)


# ---------------------------------------------------------------------------
# test_接口日志不含凭据__数据库异常的500日志也不含密码哈希与昵称
# ---------------------------------------------------------------------------


async def test_接口日志不含凭据__数据库异常的500日志也不含密码哈希与昵称(
    logging_app: Any, logging_api: Api, db_session: AsyncSession
) -> None:
    """A failing INSERT on users must not leak its bound parameters through the 500 log.

    SQLAlchemy appends ``[parameters: ...]`` to a DBAPIError message unless the engine
    hides them; the 500 handler logs that message, and the parameters carry the argon2id
    hash and the nickname.
    """
    EMAIL = "zorblax@example.com"
    NICKNAME = "zorblax"
    PASSWORD = "S3cret-pass1"
    CODE = "123456"
    FAILURE_MARKER = "users-insert-blocked-by-test"

    r = await logging_api.post(SEND_CODE_ENDPOINT, json={"email": EMAIL, "purpose": "register"})
    assert r.status_code == 200

    buf = io.StringIO()
    handler = logging.StreamHandler(buf)
    install_log_redaction([handler])
    root_logger = logging.getLogger()
    root_logger.addHandler(handler)

    try:
        await db_session.execute(
            text(
                "CREATE FUNCTION fail_users_insert() RETURNS trigger LANGUAGE plpgsql AS "
                "$fn$ BEGIN RAISE EXCEPTION 'users-insert-blocked-by-test'; END $fn$"
            )
        )
        await db_session.execute(
            text(
                "CREATE TRIGGER fail_users_insert BEFORE INSERT ON users "
                "FOR EACH ROW EXECUTE FUNCTION fail_users_insert()"
            )
        )
        await db_session.commit()

        r_reg = await logging_api.post(
            REGISTER_ENDPOINT,
            json={"email": EMAIL, "code": CODE, "password": PASSWORD},
        )
    finally:
        root_logger.removeHandler(handler)
        await db_session.rollback()
        await db_session.execute(text("DROP TRIGGER IF EXISTS fail_users_insert ON users"))
        await db_session.execute(text("DROP FUNCTION IF EXISTS fail_users_insert()"))
        await db_session.commit()

    assert r_reg.status_code == 500

    output = buf.getvalue()

    # Positive control: the database failure itself reached the log through the 500 handler.
    assert FAILURE_MARKER in output, f"Database error not captured. Output: {output[:500]}"

    assert "$argon2" not in output, "Password hash leaked into the 500 log"
    assert NICKNAME not in output, "Nickname leaked into the 500 log"
    assert PASSWORD not in output, "Password leaked into the 500 log"

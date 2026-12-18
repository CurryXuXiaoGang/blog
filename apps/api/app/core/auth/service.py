from __future__ import annotations

import logging
from collections.abc import Callable
from datetime import timedelta
from uuid import uuid4

from sqlalchemy.ext.asyncio import AsyncSession

from app.core.auth.emails import normalize_email
from app.core.auth.models import VerificationCode
from app.core.auth.repositories import UserRepository, VerificationCodeRepository
from app.core.auth.verification import (
    CODE_TTL_SECONDS,
    COOLDOWN_SECONDS,
    HOURLY_LIMIT,
    RETENTION_SECONDS,
    cooldown_remaining_seconds,
    generate_code,
    hash_code,
    hourly_wait_seconds,
)
from app.core.clock import Clock
from app.core.email.sender import EmailSender, EmailSendError
from app.core.errors import ConflictError, ServiceUnavailableError, TooManyRequestsError

logger = logging.getLogger(__name__)

_EMAIL_SUBJECT = "【curryxu】验证码"


def _make_body(purpose: str, code: str) -> str:
    if purpose == "register":
        return (
            f"您正在注册 curryxu 账号，验证码是 {code}，"
            "10 分钟内有效。如非本人操作，请忽略这封邮件。"
        )
    return f"您的验证码是 {code}，10 分钟内有效。如非本人操作，请忽略这封邮件。"


class VerificationCodeService:
    """Business logic for issuing email verification codes.

    The ``code_factory`` parameter (default: ``generate_code``) lets tests
    inject a deterministic code sequence via ``dependency_overrides``.
    """

    def __init__(
        self,
        session: AsyncSession,
        repo: VerificationCodeRepository,
        sender: EmailSender,
        clock: Clock,
        key: bytes,
        code_factory: Callable[[], str] = generate_code,
    ) -> None:
        self._session = session
        self._repo = repo
        self._sender = sender
        self._clock = clock
        self._key = key
        self._code_factory = code_factory

    async def issue(self, email: str, purpose: str) -> int:
        """Issue a new verification code for *email*+*purpose*.

        Returns ``COOLDOWN_SECONDS`` on success (the client must wait this long
        before requesting another code).

        Raises:
            TooManyRequestsError: cooldown has not expired, or hourly limit reached.
            ServiceUnavailableError: email could not be delivered.
        """
        now = self._clock.now()

        # (1) Acquire a transaction-level advisory lock — serialises concurrent
        #     requests for the same mailbox.
        await self._repo.acquire_lock(self._session, email, purpose)

        # (2) Fetch the most-recent HOURLY_LIMIT timestamps for this mailbox.
        recent = await self._repo.get_recent_created_at(self._session, email, purpose, HOURLY_LIMIT)

        # Cooldown check (uses the most-recent record).
        cooldown = cooldown_remaining_seconds(recent[0] if recent else None, now)
        if cooldown > 0:
            raise TooManyRequestsError(
                f"发送太频繁，请 {cooldown} 秒后再试",
                cooldown,
            )

        # Hourly-limit check (uses all HOURLY_LIMIT records).
        wait = hourly_wait_seconds(recent, now)
        if wait > 0:
            raise TooManyRequestsError(
                "该邮箱发送验证码次数过多，请稍后再试",
                wait,
            )

        # (3) Generate code and send email BEFORE storing — a failed send must
        #     not consume a slot in the rate-limit window.
        code = self._code_factory()
        body = _make_body(purpose, code)
        try:
            await self._sender.send(to=email, subject=_EMAIL_SUBJECT, body=body)
        except EmailSendError:
            logger.error("发送失败")  # no email or code in the log
            raise ServiceUnavailableError("邮件发送失败，请稍后重试") from None

        # (4) Persist: mark old codes consumed, insert new record, clean up stale rows.
        await self._repo.consume_unconsummated(self._session, email, purpose, now)

        code_record = VerificationCode(
            id=uuid4(),
            email=email,
            purpose=purpose,
            code_hash=hash_code(email, purpose, code, self._key),
            expires_at=now + timedelta(seconds=CODE_TTL_SECONDS),
            created_at=now,  # explicit clock value — not the server default
        )
        await self._repo.insert(self._session, code_record)

        cutoff = now - timedelta(seconds=RETENTION_SECONDS)
        await self._repo.delete_old(self._session, cutoff)

        await self._session.commit()
        return COOLDOWN_SECONDS


class AuthService:
    """Orchestrates authentication flows.

    Constructor parameters grow as more tasks (register, login, …) are added;
    ``get_auth_service`` in ``deps.py`` is updated accordingly.
    """

    def __init__(
        self,
        session: AsyncSession,
        user_repo: UserRepository,
        code_service: VerificationCodeService,
    ) -> None:
        self._session = session
        self._user_repo = user_repo
        self._code_service = code_service

    async def send_code(self, raw_email: str) -> int:
        """Normalise *raw_email*, check for existing account, then issue a code.

        Returns the cooldown seconds (60) on success.
        """
        email = normalize_email(raw_email)

        if await self._user_repo.find_by_email(self._session, email) is not None:
            raise ConflictError("该邮箱已注册")

        return await self._code_service.issue(email, "register")

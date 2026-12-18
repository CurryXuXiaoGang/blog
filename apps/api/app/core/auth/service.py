from __future__ import annotations

import hmac
import logging
from collections.abc import Callable
from dataclasses import dataclass
from datetime import timedelta
from uuid import UUID, uuid4

from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.auth.emails import normalize_email
from app.core.auth.models import User, VerificationCode
from app.core.auth.passwords import PasswordHasher, password_rule_error
from app.core.auth.repositories import UserRepository, VerificationCodeRepository
from app.core.auth.tokens import TokenPair, TokenService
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
from app.core.errors import (
    BadRequestError,
    ConflictError,
    ServiceUnavailableError,
    TooManyRequestsError,
)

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

    async def verify(self, email: str, purpose: str, code: str) -> UUID:
        """Verify *code* for *email*+*purpose* and return the code record's id.

        Raises ``BadRequestError("验证码错误或已过期")`` on any failure:
        no code found, code expired, too many wrong attempts, or hash mismatch.

        The attempt counter is committed **before** the hash comparison so that
        a rollback at request end (from ``get_session``) cannot undo the increment
        and allow unlimited retries.
        """
        now = self._clock.now()

        # (1) Find the most recently created code for this mailbox.
        latest = await self._repo.latest(self._session, email, purpose)
        if latest is None:
            raise BadRequestError("验证码错误或已过期")

        # (2) Atomically claim one attempt slot.
        claimed = await self._repo.claim_attempt(self._session, latest.id, now)
        if not claimed:
            raise BadRequestError("验证码错误或已过期")

        # (3) Commit the attempt increment so it persists even if this request rolls back.
        await self._session.commit()

        # (4) Compare in constant time.
        expected = hash_code(email, purpose, code, self._key)
        if not hmac.compare_digest(latest.code_hash, expected):
            raise BadRequestError("验证码错误或已过期")

        return latest.id


@dataclass
class AuthResult:
    """Return value of ``AuthService.register`` and ``AuthService.login``."""

    tokens: TokenPair
    user: User
    is_new: bool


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
        hasher: PasswordHasher,
        token_service: TokenService,
        clock: Clock,
    ) -> None:
        self._session = session
        self._user_repo = user_repo
        self._code_service = code_service
        self._hasher = hasher
        self._token_service = token_service
        self._clock = clock

    async def send_code(self, raw_email: str) -> int:
        """Normalise *raw_email*, check for existing account, then issue a code.

        Returns the cooldown seconds (60) on success.
        """
        email = normalize_email(raw_email)

        if await self._user_repo.find_by_email(self._session, email) is not None:
            raise ConflictError("该邮箱已注册")

        return await self._code_service.issue(email, "register")

    async def register(self, raw_email: str, code: str, password: str) -> AuthResult:
        """Register a new user account.

        Order: normalise email → validate password rules → verify code →
        hash password → consume code + insert user (single transaction) →
        issue tokens.

        Password rules are checked **before** the code so that a bad password
        does not consume a verification-code attempt slot.
        """
        email = normalize_email(raw_email)

        # Validate password rules first (does not touch the DB or consume the code).
        err = password_rule_error(password)
        if err is not None:
            raise BadRequestError(err)

        # Verify code — commits the attempt counter internally.
        code_id = await self._code_service.verify(email, "register", code)

        # Hash password off the event loop.
        password_hash = await self._hasher.hash(password)

        # Build user object (local part of email, truncated to 64 chars).
        local_part = email.split("@")[0][:64]
        user = User(
            id=uuid4(),
            email=email,
            password_hash=password_hash,
            nickname=local_part,
        )

        # In one transaction: mark code consumed + insert user.
        now = self._clock.now()
        consumed = await VerificationCodeRepository.consume(self._session, code_id, now)
        if not consumed:
            raise BadRequestError("验证码错误或已过期")

        await self._user_repo.add(self._session, user)

        try:
            await self._session.commit()
        except IntegrityError:
            await self._session.rollback()
            raise ConflictError("该邮箱已注册") from None

        # Issue tokens after the commit — user.id is now persisted.
        token_pair = self._token_service.issue_pair(user.id)
        return AuthResult(tokens=token_pair, user=user, is_new=True)

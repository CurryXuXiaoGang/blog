from __future__ import annotations

import hashlib
import hmac
import logging
import secrets
from collections.abc import Callable
from datetime import datetime, timedelta
from uuid import UUID, uuid4

from sqlalchemy.ext.asyncio import AsyncSession

from app.core.auth.models import VerificationCode
from app.core.auth.repositories import VerificationCodeRepository
from app.core.clock import Clock
from app.core.email.sender import EmailSender, EmailSendError
from app.core.errors import BadRequestError, ServiceUnavailableError, TooManyRequestsError

CODE_TTL_SECONDS: int = 600
COOLDOWN_SECONDS: int = 60
HOURLY_LIMIT: int = 5
MAX_ATTEMPTS: int = 5
RETENTION_SECONDS: int = 86400

logger = logging.getLogger(__name__)

_EMAIL_SUBJECT = "【curryxu】验证码"


def cooldown_remaining_seconds(latest_created_at: datetime | None, now: datetime) -> int:
    """Return seconds left in the per-email cooldown, or 0 if the cooldown has expired."""
    if latest_created_at is None:
        return 0
    elapsed = (now - latest_created_at).total_seconds()
    remaining = COOLDOWN_SECONDS - elapsed
    return max(0, int(remaining))


def hourly_wait_seconds(recent_created_at_desc: list[datetime], now: datetime) -> int:
    """Return how many seconds until the hourly window reopens.

    ``recent_created_at_desc`` is the most-recent ``HOURLY_LIMIT`` timestamps in
    descending order.  When fewer than ``HOURLY_LIMIT`` records exist, there is no
    wait (returns 0).  When exactly ``HOURLY_LIMIT`` records exist, the wait is
    computed from the earliest (last) record: how much longer until an hour has
    passed since it was created.
    """
    if len(recent_created_at_desc) < HOURLY_LIMIT:
        return 0
    earliest = recent_created_at_desc[-1]
    hour_elapsed = (now - earliest).total_seconds()
    wait = 3600 - hour_elapsed
    return max(0, int(wait))


def hash_code(email: str, purpose: str, code: str, key: bytes) -> str:
    """Return ``HMAC-SHA256(key, 'code:<purpose>:<email>:<code>')`` as hex."""
    msg = f"code:{purpose}:{email}:{code}".encode()
    return hmac.new(key, msg, hashlib.sha256).hexdigest()


def generate_code() -> str:
    """Return a cryptographically random 6-digit verification code (zero-padded)."""
    return str(secrets.randbelow(1_000_000)).zfill(6)


def _make_body(purpose: str, code: str) -> str:
    if purpose == "register":
        return (
            f"您正在注册 curryxu 账号，验证码是 {code}，"
            "10 分钟内有效。如非本人操作，请忽略这封邮件。"
        )
    return f"您的验证码是 {code}，10 分钟内有效。如非本人操作，请忽略这封邮件。"


class VerificationCodeService:
    """Business logic for issuing and verifying email verification codes.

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

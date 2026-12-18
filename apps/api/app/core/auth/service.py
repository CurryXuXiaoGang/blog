from __future__ import annotations

from dataclasses import dataclass
from math import ceil
from uuid import UUID, uuid4

from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.auth.emails import normalize_email, try_normalize_email
from app.core.auth.models import User
from app.core.auth.passwords import PasswordHasher, password_rule_error
from app.core.auth.repositories import UserRepository, VerificationCodeRepository
from app.core.auth.tokens import InvalidTokenError, TokenPair, TokenService
from app.core.auth.verification import VerificationCodeService
from app.core.clock import Clock
from app.core.errors import BadRequestError, ConflictError, TooManyRequestsError, UnauthorizedError

MAX_FAILED_LOGINS: int = 5
LOCK_SECONDS: int = 900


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

    async def refresh(self, refresh_token: str) -> TokenPair:
        """Issue a new ``TokenPair`` from a valid refresh token.

        All failure modes raise ``UnauthorizedError`` with the same message so
        callers cannot distinguish expired tokens from tampered ones.
        """
        try:
            claims = self._token_service.decode(refresh_token, "refresh")
        except InvalidTokenError:
            raise UnauthorizedError("refresh token 已过期，请重新登录") from None

        user_id = UUID(claims.sub)
        user = await self._user_repo.find_by_id(self._session, user_id)
        if user is None or user.status != 1:
            raise UnauthorizedError("refresh token 已过期，请重新登录")

        return self._token_service.issue_pair(user.id)

    async def login(self, raw_email: str, password: str) -> AuthResult:
        """Authenticate an existing user by email and password.

        Order: normalise email (None → burn + 401) → find user → check lockout →
        check status → verify password (fail → record_failure + commit + 401) →
        clear failures if any → issue tokens.

        Does NOT apply registration password rules; ``password`` is bounded only
        by the request schema's ``max_length=256``.
        """
        now = self._clock.now()

        email = try_normalize_email(raw_email)
        if email is None:
            await self._hasher.burn(password)
            raise UnauthorizedError("邮箱或密码错误")

        user = await self._user_repo.find_by_email(self._session, email)

        # Account lockout takes priority over all other failure modes.
        if user is not None and user.locked_until is not None and user.locked_until > now:
            remaining = ceil((user.locked_until - now).total_seconds())
            minutes = ceil(remaining / 60)
            raise TooManyRequestsError(
                f"登录失败次数过多，账号已临时锁定，请 {minutes} 分钟后再试",
                remaining,
            )

        # Unknown user or inactive account: burn for timing equalisation then 401.
        if user is None or user.status != 1:
            await self._hasher.burn(password)
            raise UnauthorizedError("邮箱或密码错误")

        # Verify password.
        ok = await self._hasher.verify(password, user.password_hash)
        if not ok:
            await UserRepository.record_login_failure(
                self._session, user.id, now, MAX_FAILED_LOGINS, LOCK_SECONDS
            )
            # Commit BEFORE raising so the counter update is not rolled back.
            await self._session.commit()
            raise UnauthorizedError("邮箱或密码错误")

        # Login success — clear failure state if any.
        if user.failed_login_count > 0 or user.locked_until is not None:
            await UserRepository.clear_login_failures(self._session, user.id)
            await self._session.commit()

        token_pair = self._token_service.issue_pair(user.id)
        return AuthResult(tokens=token_pair, user=user, is_new=False)

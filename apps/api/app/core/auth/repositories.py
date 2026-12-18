from __future__ import annotations

from datetime import datetime, timedelta
from uuid import UUID

from sqlalchemy import select, text
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.auth.models import User, VerificationCode


class RateLimitRepository:
    """Data access for the ``auth_rate_limits`` table.

    All SQL uses bind parameters — no string interpolation.
    """

    @staticmethod
    async def increment(
        session: AsyncSession,
        source_key: str,
        window_start: datetime,
        now: datetime,
    ) -> int:
        """Atomically increment the counter for *source_key* in *window_start*.

        Inserts a new row (count=1) or updates an existing one (count+=1) using
        a single ``INSERT … ON CONFLICT DO UPDATE … RETURNING count`` so the
        increment is safe under concurrent callers.
        """
        result = await session.execute(
            text(
                "INSERT INTO auth_rate_limits (source_key, window_start, count) "
                "VALUES (:source_key, :window_start, 1) "
                "ON CONFLICT (source_key, window_start) DO UPDATE "
                "SET count = auth_rate_limits.count + 1, updated_at = :now "
                "RETURNING count"
            ),
            {"source_key": source_key, "window_start": window_start, "now": now},
        )
        row = result.fetchone()
        assert row is not None  # RETURNING always returns exactly one row here
        return int(row[0])

    @staticmethod
    async def purge_before(session: AsyncSession, cutoff: datetime) -> None:
        """Delete all rows whose *window_start* is earlier than *cutoff*."""
        await session.execute(
            text("DELETE FROM auth_rate_limits WHERE window_start < :cutoff"),
            {"cutoff": cutoff},
        )


class UserRepository:
    """Data access for the ``users`` table."""

    @staticmethod
    async def find_by_email(session: AsyncSession, email: str) -> User | None:
        """Return the ``User`` with the given email address, or ``None``."""
        result = await session.execute(select(User).where(User.email == email))
        return result.scalar_one_or_none()

    @staticmethod
    async def find_by_id(session: AsyncSession, user_id: UUID) -> User | None:
        """Return the ``User`` with the given id, or ``None``."""
        result = await session.execute(select(User).where(User.id == user_id))
        return result.scalar_one_or_none()

    @staticmethod
    async def add(session: AsyncSession, user: User) -> None:
        """Add *user* to the session for insertion (no commit)."""
        session.add(user)

    @staticmethod
    async def record_login_failure(
        session: AsyncSession,
        user_id: UUID,
        now: datetime,
        max_failures: int,
        lock_seconds: int,
    ) -> None:
        """Atomically increment the failed-login counter; lock the account when threshold hit.

        One atomic ``UPDATE``:
        - If ``failed_login_count + 1 >= max_failures``: set ``locked_until`` to
          ``now + lock_seconds`` and reset ``failed_login_count`` to 0.
        - Otherwise: increment ``failed_login_count`` by 1.
        """
        locked_until = now + timedelta(seconds=lock_seconds)
        await session.execute(
            text(
                "UPDATE users "
                "SET "
                "  failed_login_count = CASE "
                "    WHEN failed_login_count + 1 >= :max_failures THEN 0 "
                "    ELSE failed_login_count + 1 "
                "  END, "
                "  locked_until = CASE "
                "    WHEN failed_login_count + 1 >= :max_failures THEN :locked_until "
                "    ELSE locked_until "
                "  END, "
                "  updated_at = :now "
                "WHERE id = :user_id"
            ),
            {
                "user_id": user_id,
                "now": now,
                "max_failures": max_failures,
                "locked_until": locked_until,
            },
        )

    @staticmethod
    async def clear_login_failures(session: AsyncSession, user_id: UUID) -> None:
        """Reset ``failed_login_count`` to 0 and clear ``locked_until``."""
        await session.execute(
            text(
                "UPDATE users "
                "SET failed_login_count = 0, locked_until = NULL, updated_at = NOW() "
                "WHERE id = :user_id"
            ),
            {"user_id": user_id},
        )

    @staticmethod
    async def record_terms_consent(
        session: AsyncSession,
        user_id: UUID,
        version: str,
        agreed_at: datetime,
    ) -> None:
        """Record the user's agreement to *version* of the terms of service at *agreed_at*."""
        await session.execute(
            text(
                "UPDATE users "
                "SET terms_version = :version, terms_agreed_at = :agreed_at, "
                "    updated_at = :agreed_at "
                "WHERE id = :user_id"
            ),
            {"user_id": user_id, "version": version, "agreed_at": agreed_at},
        )


class VerificationCodeRepository:
    """Data access for the ``auth_verification_codes`` table.

    All SQL uses bind parameters — no string interpolation.
    """

    @staticmethod
    async def acquire_lock(session: AsyncSession, email: str, purpose: str) -> None:
        """Acquire a transaction-level advisory lock keyed on email+purpose.

        Blocks until no other transaction holds the same lock, ensuring that
        concurrent requests for the same mailbox are serialised.
        """
        await session.execute(
            text("SELECT pg_advisory_xact_lock(hashtextextended(:key, 0))"),
            {"key": f"{email}:{purpose}"},
        )

    @staticmethod
    async def get_recent_created_at(
        session: AsyncSession,
        email: str,
        purpose: str,
        limit: int,
    ) -> list[datetime]:
        """Return the most-recent *limit* ``created_at`` timestamps (newest first)."""
        result = await session.execute(
            text(
                "SELECT created_at FROM auth_verification_codes "
                "WHERE email = :email AND purpose = :purpose "
                "ORDER BY created_at DESC LIMIT :limit"
            ),
            {"email": email, "purpose": purpose, "limit": limit},
        )
        return [row[0] for row in result.fetchall()]

    @staticmethod
    async def consume_unconsummated(
        session: AsyncSession, email: str, purpose: str, now: datetime
    ) -> None:
        """Mark every unconsumed code for *email*+*purpose* as consumed at *now*."""
        await session.execute(
            text(
                "UPDATE auth_verification_codes "
                "SET consumed_at = :now, updated_at = :now "
                "WHERE email = :email AND purpose = :purpose AND consumed_at IS NULL"
            ),
            {"email": email, "purpose": purpose, "now": now},
        )

    @staticmethod
    async def insert(session: AsyncSession, code: VerificationCode) -> None:
        """Add *code* to the session for insertion."""
        session.add(code)

    @staticmethod
    async def delete_old(session: AsyncSession, cutoff: datetime) -> None:
        """Delete all verification-code rows created before *cutoff*."""
        await session.execute(
            text("DELETE FROM auth_verification_codes WHERE created_at < :cutoff"),
            {"cutoff": cutoff},
        )

    @staticmethod
    async def find_by_id(session: AsyncSession, code_id: UUID) -> VerificationCode | None:
        """Return the ``VerificationCode`` with the given id, or ``None``."""
        result = await session.execute(
            select(VerificationCode).where(VerificationCode.id == code_id)
        )
        return result.scalar_one_or_none()

    @staticmethod
    async def latest(session: AsyncSession, email: str, purpose: str) -> VerificationCode | None:
        """Return the most-recently created code for *email*+*purpose*, or ``None``."""
        result = await session.execute(
            select(VerificationCode)
            .where(VerificationCode.email == email, VerificationCode.purpose == purpose)
            .order_by(VerificationCode.created_at.desc())
            .limit(1)
        )
        return result.scalar_one_or_none()

    @staticmethod
    async def claim_attempt(session: AsyncSession, code_id: UUID, now: datetime) -> bool:
        """Atomically increment the attempt counter if the code is still claimable.

        A code is claimable when it is unconsumed, unexpired, and has fewer than
        ``MAX_ATTEMPTS`` (5) prior attempts.  Returns ``True`` if the row was
        updated (attempt slot claimed), ``False`` otherwise.
        """
        result = await session.execute(
            text(
                "UPDATE auth_verification_codes "
                "SET attempts = attempts + 1, updated_at = :now "
                "WHERE id = :id "
                "  AND consumed_at IS NULL "
                "  AND expires_at > :now "
                "  AND attempts < 5 "
                "RETURNING id"
            ),
            {"id": code_id, "now": now},
        )
        return result.fetchone() is not None

    @staticmethod
    async def consume(session: AsyncSession, code_id: UUID, now: datetime) -> bool:
        """Mark the code as consumed at *now*.

        Returns ``True`` if the row was updated (was not already consumed),
        ``False`` if the code had already been consumed.
        """
        result = await session.execute(
            text(
                "UPDATE auth_verification_codes "
                "SET consumed_at = :now, updated_at = :now "
                "WHERE id = :id AND consumed_at IS NULL "
                "RETURNING id"
            ),
            {"id": code_id, "now": now},
        )
        return result.fetchone() is not None

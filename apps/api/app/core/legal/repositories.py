from __future__ import annotations

from datetime import datetime

from sqlalchemy import select, text
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.legal.models import LegalDocument


class LegalDocumentRepository:
    """Data access for the ``legal_documents`` table.

    All SQL uses bind parameters — no string interpolation.
    """

    @staticmethod
    async def find_active(session: AsyncSession, doc_type: str) -> LegalDocument | None:
        """Return the active document for *doc_type*, or ``None`` if none is active."""
        result = await session.execute(
            select(LegalDocument).where(
                LegalDocument.type == doc_type,
                LegalDocument.is_active.is_(True),
            )
        )
        return result.scalar_one_or_none()

    @staticmethod
    async def find_active_version(session: AsyncSession, doc_type: str) -> str | None:
        """Return the version string of the active document for *doc_type*, or ``None``."""
        result = await session.execute(
            select(LegalDocument.version).where(
                LegalDocument.type == doc_type,
                LegalDocument.is_active.is_(True),
            )
        )
        return result.scalar_one_or_none()

    @staticmethod
    async def deactivate_active(
        session: AsyncSession,
        doc_type: str,
        now: datetime,
    ) -> None:
        """Deactivate all active rows for *doc_type*, setting ``updated_at`` to *now*."""
        await session.execute(
            text(
                "UPDATE legal_documents "
                "SET is_active = FALSE, updated_at = :now "
                "WHERE type = :type AND is_active IS TRUE"
            ),
            {"type": doc_type, "now": now},
        )

    @staticmethod
    async def add(session: AsyncSession, doc: LegalDocument) -> None:
        """Add *doc* to the session for insertion (no commit)."""
        session.add(doc)

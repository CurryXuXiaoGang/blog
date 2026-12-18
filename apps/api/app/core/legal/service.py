from __future__ import annotations

import logging
from datetime import datetime
from pathlib import Path
from uuid import UUID, uuid4

from sqlalchemy import text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.core.auth.repositories import UserRepository
from app.core.clock import Clock
from app.core.errors import BadRequestError, NotFoundError
from app.core.legal.constants import LEGAL_CURRENT_VERSION, SEEDS_DIR
from app.core.legal.models import LegalDocument
from app.core.legal.repositories import LegalDocumentRepository
from app.core.legal.schemas import LegalDocumentView, LegalVersions

logger = logging.getLogger(__name__)


async def publish_seed_documents(
    session_factory: async_sessionmaker[AsyncSession],
    *,
    version: str = LEGAL_CURRENT_VERSION,
    seeds_dir: Path = SEEDS_DIR,
) -> None:
    """Publish the seed HTML documents for all legal document types.

    For each type, if the active version already matches *version* the row is
    left unchanged.  Otherwise the existing active row is deactivated and a new
    active row is inserted in a single transaction.  When two callers race, the
    one that loses the unique-index conflict silently ignores the error (the
    document is already published by the winner).
    """
    for doc_type in ("terms", "privacy"):
        html = (seeds_dir / f"{doc_type}.html").read_text(encoding="utf-8")
        session = session_factory()
        try:
            try:
                async with session.begin():
                    current_version = await LegalDocumentRepository.find_active_version(
                        session, doc_type
                    )
                    if current_version == version:
                        continue  # already up to date

                    # Deactivate old active rows for this type
                    await session.execute(
                        text(
                            "UPDATE legal_documents "
                            "SET is_active = FALSE, updated_at = NOW() "
                            "WHERE type = :type AND is_active IS TRUE"
                        ),
                        {"type": doc_type},
                    )

                    # Insert new active row
                    doc = LegalDocument(
                        id=uuid4(),
                        type=doc_type,
                        version=version,
                        html_content=html,
                        is_active=True,
                    )
                    await LegalDocumentRepository.add(session, doc)
            except IntegrityError:
                # Concurrent insert from another worker; document already published.
                pass
        finally:
            await session.close()


async def publish_seed_documents_safely(
    session_factory: async_sessionmaker[AsyncSession],
) -> None:
    """Wrapper around :func:`publish_seed_documents` that never raises.

    On failure, logs only the exception type name so that connection strings
    and passwords are never written to logs.
    """
    try:
        await publish_seed_documents(session_factory)
    except Exception as exc:  # noqa: BLE001
        logger.warning(type(exc).__name__)


class LegalService:
    """Business logic for legal document retrieval and consent recording."""

    def __init__(
        self,
        session: AsyncSession,
        repo: LegalDocumentRepository,
        user_repo: UserRepository,
        clock: Clock,
    ) -> None:
        self._session = session
        self._repo = repo
        self._user_repo = user_repo
        self._clock = clock

    async def get_document(self, doc_type: str) -> LegalDocumentView:
        """Return the active legal document for *doc_type*.

        Raises :class:`~app.core.errors.NotFoundError` when no active
        document exists for the given type.
        """
        doc = await self._repo.find_active(self._session, doc_type)
        if doc is None:
            raise NotFoundError(f"No active {doc_type} document found")
        return LegalDocumentView(version=doc.version, html=doc.html_content)

    async def get_versions(self) -> LegalVersions:
        """Return the active version strings for all document types.

        Fields are ``None`` when no active document exists for a type.
        """
        terms_version = await self._repo.find_active_version(self._session, "terms")
        privacy_version = await self._repo.find_active_version(self._session, "privacy")
        return LegalVersions(terms_version=terms_version, privacy_version=privacy_version)

    async def agree(self, user_id: UUID, version: str) -> None:
        """Record the user's consent to the terms of service.

        The *version* must exactly match the currently active terms version.
        Raises :class:`~app.core.errors.BadRequestError` otherwise.
        """
        active_terms = await self._repo.find_active(self._session, "terms")
        if active_terms is None or active_terms.version != version:
            raise BadRequestError("Invalid or outdated version")
        now: datetime = self._clock.now()
        await self._user_repo.record_terms_consent(self._session, user_id, version, now)
        await self._session.commit()

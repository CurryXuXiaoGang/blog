from __future__ import annotations

from app.core.schemas import CamelModel


class LegalDocumentView(CamelModel):
    """Response body for GET /api/v1/legal/terms and GET /api/v1/legal/privacy."""

    version: str
    html: str


class LegalVersions(CamelModel):
    """Response body for GET /api/v1/legal/version."""

    terms_version: str | None
    privacy_version: str | None


class AgreeRequest(CamelModel):
    """Request body for POST /api/v1/legal/agree."""

    version: str


class AgreeResponse(CamelModel):
    """Response body for POST /api/v1/legal/agree."""

    success: bool

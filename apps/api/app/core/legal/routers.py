from __future__ import annotations

from hashlib import sha256
from typing import Annotated

from fastapi import APIRouter, Depends, Request
from fastapi.responses import Response
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.auth.deps import current_user, get_clock
from app.core.auth.models import User
from app.core.auth.repositories import UserRepository
from app.core.clock import Clock
from app.core.db.session import get_session
from app.core.legal.repositories import LegalDocumentRepository
from app.core.legal.schemas import AgreeRequest, AgreeResponse, LegalDocumentView, LegalVersions
from app.core.legal.service import LegalService
from app.core.problem import problem_responses

legal_router = APIRouter(prefix="/legal", tags=["legal"])

_CACHE_CONTROL = "public, max-age=300"


def _make_etag(version: str, html: str) -> str:
    """Return a quoted ETag computed as sha256(``version + '\\n' + html``)."""
    digest = sha256(f"{version}\n{html}".encode()).hexdigest()
    return f'"{digest}"'


def _apply_cache_headers(
    etag: str,
    request: Request,
    response: Response,
) -> Response | None:
    """Return a 304 Response when If-None-Match matches, else set headers and return None."""
    if_none_match = request.headers.get("if-none-match")
    if if_none_match and (if_none_match == etag or if_none_match == "*"):
        return Response(
            status_code=304,
            headers={"Cache-Control": _CACHE_CONTROL, "ETag": etag},
        )
    response.headers["Cache-Control"] = _CACHE_CONTROL
    response.headers["ETag"] = etag
    return None


async def get_legal_service(
    session: Annotated[AsyncSession, Depends(get_session)],
    clock: Annotated[Clock, Depends(get_clock)],
) -> LegalService:
    """Build a :class:`~app.core.legal.service.LegalService` for the current request."""
    return LegalService(
        session=session,
        repo=LegalDocumentRepository(),
        user_repo=UserRepository(),
        clock=clock,
    )


def _legal_document_response(
    view: LegalDocumentView,
    request: Request,
    response: Response,
) -> LegalDocumentView | Response:
    """Apply ETag / 304 logic and set cache headers for a legal document response."""
    etag = _make_etag(view.version, view.html)
    return _apply_cache_headers(etag, request, response) or view


@legal_router.get(
    "/terms",
    response_model=LegalDocumentView,
    responses=problem_responses(404, 500),
)
async def get_legal_terms(
    request: Request,
    response: Response,
    service: Annotated[LegalService, Depends(get_legal_service)],
) -> LegalDocumentView | Response:
    """Return the currently active terms-of-service document."""
    view = await service.get_document("terms")
    return _legal_document_response(view, request, response)


@legal_router.get(
    "/privacy",
    response_model=LegalDocumentView,
    responses=problem_responses(404, 500),
)
async def get_legal_privacy(
    request: Request,
    response: Response,
    service: Annotated[LegalService, Depends(get_legal_service)],
) -> LegalDocumentView | Response:
    """Return the currently active privacy-policy document."""
    view = await service.get_document("privacy")
    return _legal_document_response(view, request, response)


@legal_router.get(
    "/version",
    response_model=LegalVersions,
    responses=problem_responses(500),
)
async def get_legal_version(
    request: Request,
    response: Response,
    service: Annotated[LegalService, Depends(get_legal_service)],
) -> LegalVersions | Response:
    """Return the active version identifiers for all legal documents."""
    versions = await service.get_versions()
    etag_digest = sha256(
        f"{versions.terms_version or ''}\n{versions.privacy_version or ''}".encode()
    ).hexdigest()
    etag = f'"{etag_digest}"'
    return _apply_cache_headers(etag, request, response) or versions


@legal_router.post(
    "/agree",
    response_model=AgreeResponse,
    responses=problem_responses(400, 401, 500),
)
async def agree_legal_terms(
    body: AgreeRequest,
    user: Annotated[User, Depends(current_user)],
    service: Annotated[LegalService, Depends(get_legal_service)],
) -> AgreeResponse:
    """Record the authenticated user's consent to the specified terms version."""
    await service.agree(user.id, body.version)
    return AgreeResponse(success=True)

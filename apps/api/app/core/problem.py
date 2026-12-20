from __future__ import annotations

import http
import logging
from typing import Any

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from starlette.exceptions import HTTPException as StarletteHTTPException

from app.core.errors import DomainError
from app.core.schemas import CamelModel

logger = logging.getLogger(__name__)

PROBLEM_JSON = "application/problem+json"


class ProblemDetails(CamelModel):
    """RFC 9457 problem detail schema used by all error responses."""

    type: str
    title: str
    status: int
    detail: str
    status_code: int
    message: str | list[str]
    error: str
    retry_after_seconds: int | None = None


def problem_responses(*statuses: int) -> dict[int | str, dict[str, Any]]:
    """Build a FastAPI ``responses`` mapping for the given HTTP status codes.

    Each entry declares ``application/problem+json`` as its content type and
    references the ``ProblemDetails`` component schema, so the generated
    OpenAPI contract and TypeScript client carry the correct error types.
    """
    return {
        status: {
            "description": http.HTTPStatus(status).phrase,
            "content": {
                PROBLEM_JSON: {
                    "schema": {"$ref": "#/components/schemas/ProblemDetails"},
                }
            },
        }
        for status in statuses
    }


def _problem_response(
    status: int,
    message: str | list[str],
    headers: dict[str, str] | None = None,
    extra: dict[str, object] | None = None,
) -> JSONResponse:
    phrase = http.HTTPStatus(status).phrase

    detail = "；".join(message) if isinstance(message, list) else message

    body: dict[str, object] = {
        "type": "about:blank",
        "title": phrase,
        "status": status,
        "detail": detail,
        "statusCode": status,
        "message": message,
        "error": phrase,
    }

    if extra:
        body.update(extra)

    return JSONResponse(
        content=body,
        status_code=status,
        headers=headers or {},
        media_type=PROBLEM_JSON,
    )


def install_error_handlers(app: FastAPI) -> None:
    """Register RFC 9457 problem+json error handlers on *app*."""

    @app.exception_handler(DomainError)
    async def _domain_error_handler(request: Request, exc: DomainError) -> JSONResponse:
        return _problem_response(
            exc.status_code,
            exc.message,
            headers=exc.headers,
            extra=exc.extra,
        )

    @app.exception_handler(RequestValidationError)
    async def _validation_error_handler(
        request: Request, exc: RequestValidationError
    ) -> JSONResponse:
        messages: list[str] = []
        for error in exc.errors():
            loc_parts = error["loc"]
            loc = ".".join(str(x) for x in loc_parts if x != "body")
            msg = error["msg"]
            messages.append(f"{loc}: {msg}")
        return _problem_response(400, messages)

    @app.exception_handler(StarletteHTTPException)
    async def _http_exception_handler(
        request: Request, exc: StarletteHTTPException
    ) -> JSONResponse:
        message = exc.detail if isinstance(exc.detail, str) else str(exc.detail)
        return _problem_response(exc.status_code, message)

    @app.exception_handler(Exception)
    async def _unhandled_exception_handler(request: Request, exc: Exception) -> JSONResponse:
        logger.exception("unhandled error")
        return _problem_response(500, "Internal server error")

from __future__ import annotations

import http
import logging
from collections.abc import Sequence
from typing import Any

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from pydantic.alias_generators import to_camel
from starlette.exceptions import HTTPException as StarletteHTTPException

from app.core.errors import DomainError
from app.core.schemas import CamelModel, CurrentVersion, FieldError

logger = logging.getLogger(__name__)

PROBLEM_JSON = "application/problem+json"

# the authoring API: its errors are made for the writing pages
_ADMIN_PREFIX = "/api/v1/admin/"
# the API of a signed-in reader
_READER_PREFIX = "/api/v1/me/"
# what the site owner's console asks, server to server
_OWNER_PREFIX = "/api/v1/internal/owner/"
# none of them is ever cached
PRIVATE_HEADERS = {"Cache-Control": "private, no-store"}

_ERROR_CODES = {"missing": "required", "string_too_long": "too_long", "too_long": "too_long"}
# fixed wording: pydantic's own messages can quote the input
_ERROR_MESSAGES = {"required": "此项必填", "too_long": "内容过长", "invalid_format": "格式不正确"}


def is_admin_path(path: str) -> bool:
    return path.startswith(_ADMIN_PREFIX)


def is_reader_path(path: str) -> bool:
    return path.startswith(_READER_PREFIX)


def is_private_path(path: str) -> bool:
    return is_admin_path(path) or is_reader_path(path) or path.startswith(_OWNER_PREFIX)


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
    code: str | None = None
    params: dict[str, int] | None = None
    errors: list[FieldError] | None = None
    current: CurrentVersion | None = None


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


def problem_response(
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


def _field_name(error: dict[str, Any]) -> str:
    source, *rest = error["loc"]
    # the name of an unknown field is the client's own text, and an int is a position in bad JSON
    if rest and isinstance(rest[0], str) and error["type"] != "extra_forbidden":
        return to_camel(rest[0])
    return str(source)


def invalid_fields(errors: Sequence[Any]) -> list[dict[str, str]]:
    """What pydantic refused, as `validation_failed` names it: never quoting what was sent."""
    return [
        _field_error(_field_name(e), _ERROR_CODES.get(e["type"], "invalid_format")) for e in errors
    ]


def _field_error(field: str, code: str) -> dict[str, str]:
    return FieldError(field=field, code=code, message=_ERROR_MESSAGES[code]).model_dump()


def _invalid_admin_request(errors: list[dict[str, str]]) -> JSONResponse:
    return problem_response(
        400, "提交的内容不符合要求", extra={"code": "validation_failed", "errors": errors}
    )


def unreadable_body() -> list[dict[str, str]]:
    return [_field_error("body", "invalid_format")]


def install_error_handlers(app: FastAPI) -> None:
    """Register RFC 9457 problem+json error handlers on *app*."""

    @app.exception_handler(DomainError)
    async def _domain_error_handler(request: Request, exc: DomainError) -> JSONResponse:
        return problem_response(
            exc.status_code,
            exc.message,
            headers=exc.headers,
            extra=exc.extra,
        )

    @app.exception_handler(RequestValidationError)
    async def _validation_error_handler(
        request: Request, exc: RequestValidationError
    ) -> JSONResponse:
        if is_admin_path(request.scope["path"]):
            return _invalid_admin_request(invalid_fields(exc.errors()))
        messages: list[str] = []
        for error in exc.errors():
            loc_parts = error["loc"]
            loc = ".".join(str(x) for x in loc_parts if x != "body")
            msg = error["msg"]
            messages.append(f"{loc}: {msg}")
        return problem_response(400, messages)

    @app.exception_handler(StarletteHTTPException)
    async def _http_exception_handler(
        request: Request, exc: StarletteHTTPException
    ) -> JSONResponse:
        # FastAPI answers a body it cannot decode with a bare 400
        if exc.status_code == 400 and is_admin_path(request.scope["path"]):
            return _invalid_admin_request(unreadable_body())
        message = exc.detail if isinstance(exc.detail, str) else str(exc.detail)
        return problem_response(exc.status_code, message)

    @app.exception_handler(Exception)
    async def _unhandled_exception_handler(request: Request, exc: Exception) -> JSONResponse:
        logger.exception("unhandled error")
        # this handler runs outside every user middleware, so it adds the header itself
        headers = PRIVATE_HEADERS if is_private_path(request.scope["path"]) else None
        return problem_response(500, "Internal server error", headers=headers)

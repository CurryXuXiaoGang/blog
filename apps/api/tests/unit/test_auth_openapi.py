"""Tests for account-auth API's OpenAPI response declarations.

Verifies that every operation declares its success and error responses with the
correct HTTP status codes, application/problem+json content type, and reference
to the ProblemDetails schema.  Also verifies that no spurious 422 responses are
declared (the API converts validation failures to 400).
"""

from __future__ import annotations

from fastapi import FastAPI

from app.core.config import Settings
from app.main import create_app


def _make_app_no_db() -> FastAPI:
    settings = Settings(
        database_url="postgresql+psycopg://openapi:openapi@localhost:5432/openapi",
    )
    return create_app(settings=settings)


# ---------------------------------------------------------------------------
# Expected operation table.
# Format: operation_id -> (path, http_method, success_status, [error_statuses])
# Error statuses are the codes that MUST be declared with application/problem+json
# and a $ref to ProblemDetails.
# ---------------------------------------------------------------------------
_EXPECTED_OPERATIONS: dict[str, tuple[str, str, int, list[int]]] = {
    "send_code": (
        "/api/v1/auth/email/send-code",
        "post",
        200,
        [400, 409, 429, 500, 503],
    ),
    "register": (
        "/api/v1/auth/register",
        "post",
        201,
        [400, 409, 429, 500],
    ),
    "login": (
        "/api/v1/auth/login",
        "post",
        200,
        [400, 401, 429, 500],
    ),
    "refresh": (
        "/api/v1/auth/refresh",
        "post",
        201,
        [400, 401, 500],
    ),
    "logout": (
        "/api/v1/auth/logout",
        "post",
        200,
        [500],
    ),
    "get_me": (
        "/api/v1/users/me",
        "get",
        200,
        [401, 500],
    ),
    "get_legal_terms": (
        "/api/v1/legal/terms",
        "get",
        200,
        [404, 500],
    ),
    "get_legal_privacy": (
        "/api/v1/legal/privacy",
        "get",
        200,
        [404, 500],
    ),
    "get_legal_version": (
        "/api/v1/legal/version",
        "get",
        200,
        [500],
    ),
    "agree_legal_terms": (
        "/api/v1/legal/agree",
        "post",
        200,
        [400, 401, 500],
    ),
}


def test_接口错误格式__OpenAPI声明成功与错误响应() -> None:  # noqa: N802
    """Every operation must declare its success response and all required error
    responses with application/problem+json content type referencing ProblemDetails.
    """
    app = _make_app_no_db()
    spec = app.openapi()
    paths = spec.get("paths", {})

    for oid, (path, method, success_status, error_statuses) in _EXPECTED_OPERATIONS.items():
        assert path in paths, f"{oid}: path {path!r} not found in spec"
        path_item = paths[path]
        assert method in path_item, f"{oid}: method {method!r} not found for {path!r}"
        operation = path_item[method]

        responses = operation.get("responses", {})

        # Success response must exist.
        success_key = str(success_status)
        assert success_key in responses, (
            f"{oid}: missing success response {success_status}; declared: {list(responses.keys())}"
        )

        # Every required error response must exist with the right content type and schema.
        for status in error_statuses:
            status_key = str(status)
            assert status_key in responses, (
                f"{oid}: missing error response {status}; declared: {list(responses.keys())}"
            )
            error_resp = responses[status_key]
            content = error_resp.get("content", {})
            assert "application/problem+json" in content, (
                f"{oid} {status}: content type application/problem+json missing; "
                f"content keys: {list(content.keys())}"
            )
            schema = content["application/problem+json"].get("schema", {})
            ref = schema.get("$ref", "")
            assert "ProblemDetails" in ref, (
                f"{oid} {status}: schema $ref does not reference ProblemDetails; got {ref!r}"
            )


def test_openapi__全部业务路径带_api_v1_前缀() -> None:  # noqa: N802
    """All business paths (excluding /healthz and /readyz) must start with /api/v1/."""
    app = _make_app_no_db()
    spec = app.openapi()

    for path in spec.get("paths", {}):
        if path in {"/healthz", "/readyz"}:
            continue
        assert path.startswith("/api/v1/"), f"Business path {path!r} does not start with /api/v1/"


def test_openapi__不声明422() -> None:  # noqa: N802
    """No operation may declare a 422 response, and the HTTPValidationError /
    ValidationError schemas must not appear in components (they describe a
    response type the API never returns).
    """
    app = _make_app_no_db()
    spec = app.openapi()

    # No operation should declare 422.
    for path, path_item in spec.get("paths", {}).items():
        for method, operation in path_item.items():
            if not isinstance(operation, dict):
                continue
            responses = operation.get("responses", {})
            assert "422" not in responses, f"{method.upper()} {path} declares a 422 response"

    # Unused validation-error schemas must not appear in components.
    schemas = spec.get("components", {}).get("schemas", {})
    assert "HTTPValidationError" not in schemas, (
        "HTTPValidationError schema still present in components"
    )
    assert "ValidationError" not in schemas, "ValidationError schema still present in components"

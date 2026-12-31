"""Tests for the OpenAPI contract and operationId pipeline.

Design note (D11): operationId must equal the Python view-function name so
the generated TypeScript client uses readable, stable names.  We verify this
through Starlette's public `url_path_for(name, **params)` API, which resolves
routes by their registered name — the same value that is used as operationId
when `generate_unique_id_function=operation_id` is wired up.  This avoids
any dependence on FastAPI's private `_IncludedRouter` internals while also
exercising the full prefix chain (nested include_router calls).
"""

from __future__ import annotations

import re

from fastapi import FastAPI
from fastapi.responses import JSONResponse
from fastapi.routing import APIRoute, APIRouter
from pydantic import BaseModel

from app.core.config import Settings
from app.core.openapi import operation_id
from app.core.problem import problem_responses
from app.main import create_app


def _make_app_no_db() -> FastAPI:
    settings = Settings(
        database_url="postgresql+psycopg://openapi:openapi@localhost:5432/openapi",
    )
    return create_app(settings=settings)


def _url_path_for_with_dummies(app: FastAPI, name: str, spec_path: str) -> str:
    """Call app.url_path_for(name) filling OpenAPI path parameters with 'x'."""
    param_names = re.findall(r"\{(\w+)\}", spec_path)
    dummy_params = {p: "x" for p in param_names}
    return str(app.url_path_for(name, **dummy_params))


# ---------------------------------------------------------------------------
# Test (a): behaviour test on a purpose-built app
#
# Exercises every prefix-composition variant in one tree:
#   • A route mounted directly on the app (no prefix at all).
#   • A router included at the APP level with prefix= on the include call
#     (not in the APIRouter constructor) → prefix="/x" on include_router.
#   • That router itself carries a constructor prefix="/api/v1".
#   • An intermediate "mid" router (constructor prefix="/mid") that includes
#     sub_sub with prefix= on the include call → prefix="/inner".
#   • Path-parameter routes and two HTTP methods on the same path.
#
# Full prefix chain for the leaf routes:
#   /x  (include call)  +  /api/v1  (constructor)  +  /mid  (constructor)
#   +  /inner  (include call)  +  /{item_id}  =  /x/api/v1/mid/inner/{item_id}
# ---------------------------------------------------------------------------
def test_openapi__行为测试__多级路由前缀下operationId等于函数名() -> None:
    # Build the app first so decorators can reference it.
    app_under_test = FastAPI(generate_unique_id_function=operation_id)
    sub_sub = APIRouter()  # no constructor prefix — prefix supplied on include call
    mid = APIRouter(prefix="/mid")
    router = APIRouter(prefix="/api/v1")

    @app_under_test.get("/health")
    async def check_health() -> JSONResponse:
        return JSONResponse({})

    @router.get("/users")
    async def list_users() -> JSONResponse:
        return JSONResponse({})

    @router.get("/users/{user_id}")
    async def get_user(user_id: str) -> JSONResponse:
        return JSONResponse({})

    @sub_sub.get("/{item_id}")
    async def get_item(item_id: str) -> JSONResponse:
        return JSONResponse({})

    @sub_sub.delete("/{item_id}")
    async def delete_item(item_id: str) -> JSONResponse:
        return JSONResponse({})

    mid.include_router(sub_sub, prefix="/inner")  # prefix on the include call
    router.include_router(mid)
    app_under_test.include_router(router, prefix="/x")  # prefix on the include call

    spec = app_under_test.openapi()
    expected_paths = {
        "/health",
        "/x/api/v1/users",
        "/x/api/v1/users/{user_id}",
        "/x/api/v1/mid/inner/{item_id}",
    }
    assert set(spec.get("paths", {}).keys()) == expected_paths

    # Every operationId must equal the view-function name, resolvable via url_path_for.
    seen_oids: list[str] = []
    for spec_path, path_item in spec["paths"].items():
        for http_method, operation in path_item.items():
            if not isinstance(operation, dict) or "operationId" not in operation:
                continue
            oid = operation["operationId"]
            seen_oids.append(oid)
            resolved = _url_path_for_with_dummies(app_under_test, oid, spec_path)
            expected_resolved = re.sub(r"\{(\w+)\}", "x", spec_path)
            assert resolved == expected_resolved, (
                f"url_path_for('{oid}') = {resolved!r}, want {expected_resolved!r}"
                f" for {http_method.upper()} {spec_path}"
            )

    expected_oids = {"check_health", "list_users", "get_user", "get_item", "delete_item"}
    assert set(seen_oids) == expected_oids
    assert len(seen_oids) == len(set(seen_oids)), f"Duplicate operationIds: {seen_oids}"


# ---------------------------------------------------------------------------
# Test (b): real app via create_app — public-API proof that every operationId
# equals its view-function name and all are unique.
#
# Starlette resolves routes by their registered name, which is the view
# function's __name__.  Setting generate_unique_id_function=operation_id makes
# FastAPI use that same name as the operationId.  url_path_for(oid, **dummies)
# succeeds iff oid is a registered route name, and returns the full spec path
# with dummies filled in — confirming the two are identical.  Any drift between
# operationId and route name would raise starlette.routing.NoMatchFound.
# ---------------------------------------------------------------------------
def test_openapi__operationId等于路由函数名且全局唯一() -> None:
    app = _make_app_no_db()
    spec = app.openapi()

    all_operation_ids: list[str] = []
    for spec_path, path_item in spec.get("paths", {}).items():
        for http_method, operation in path_item.items():
            if not isinstance(operation, dict) or "operationId" not in operation:
                continue
            oid = operation["operationId"]
            all_operation_ids.append(oid)

            resolved = _url_path_for_with_dummies(app, oid, spec_path)
            expected_resolved = re.sub(r"\{(\w+)\}", "x", spec_path)
            assert resolved == expected_resolved, (
                f"url_path_for('{oid}') = {resolved!r}, want {expected_resolved!r}"
                f" for {http_method.upper()} {spec_path} — operationId does not"
                " equal the route's registered name"
            )

    assert len(all_operation_ids) > 0, "No operations found in OpenAPI spec"
    assert len(all_operation_ids) == len(set(all_operation_ids)), (
        f"Duplicate operationIds: {all_operation_ids}"
    )


def test_openapi__含healthz与readyz() -> None:
    app = _make_app_no_db()
    spec = app.openapi()

    operation_ids: set[str] = set()
    for path_item in spec.get("paths", {}).values():
        for op in path_item.values():
            if isinstance(op, dict) and "operationId" in op:
                operation_ids.add(op["operationId"])

    assert "healthz" in operation_ids, f"healthz not in {operation_ids}"
    assert "readyz" in operation_ids, f"readyz not in {operation_ids}"


def test_operation_id__returns_route_name() -> None:
    # Verify operation_id() uses route.name via the public APIRoute constructor.
    def my_view() -> None: ...

    route = APIRoute("/test", my_view, methods=["GET"])
    assert operation_id(route) == "my_view"
    assert operation_id(route) == route.name


def test_博客后端不提供账号接口__接口契约里只剩探针() -> None:
    settings = Settings(
        database_url="postgresql+psycopg://openapi:openapi@localhost:5432/openapi",
    )
    app = create_app(settings)
    paths = set(app.openapi()["paths"])
    account_prefixes = ("/api/v1/auth", "/api/v1/users", "/api/v1/legal")
    # public author profiles share the "/api/v1/auth" prefix without being accounts
    account_paths = {
        p
        for p in paths
        if p.startswith(account_prefixes) and not f"{p}/".startswith("/api/v1/authors/")
    }
    assert not account_paths, f"account paths in spec: {account_paths}"
    assert {"/healthz", "/readyz"} <= paths, f"probes missing from spec: {paths}"


class _ProblemResponsesBody(BaseModel):
    value: str


_problem_responses_probe = APIRouter()


@_problem_responses_probe.post("/probe/check", responses=problem_responses(401))
async def _problem_responses_probe_check(body: _ProblemResponsesBody) -> JSONResponse:
    return JSONResponse({})


def test_openapi__problem_responses声明problem加json且无422() -> None:
    """probe router with a pydantic body + problem_responses(401) verifies:
    - 401 uses application/problem+json referencing ProblemDetails
    - no operation declares 422
    - components.schemas contains ProblemDetails but not HTTPValidationError / ValidationError
    """
    settings = Settings(
        database_url="postgresql+psycopg://openapi:openapi@localhost:5432/openapi",
    )
    app = create_app(settings)
    app.include_router(_problem_responses_probe)

    spec = app.openapi()
    paths = spec.get("paths", {})

    # 401 response must reference ProblemDetails via application/problem+json
    probe_op = paths["/probe/check"]["post"]
    responses = probe_op.get("responses", {})
    assert "401" in responses, f"401 not declared; responses: {list(responses.keys())}"
    content_401 = responses["401"].get("content", {})
    assert "application/problem+json" in content_401, (
        f"401 missing application/problem+json; content: {list(content_401.keys())}"
    )
    ref = content_401["application/problem+json"]["schema"]["$ref"]
    assert "ProblemDetails" in ref, f"$ref does not reference ProblemDetails: {ref!r}"

    # No operation anywhere may declare 422
    for path, path_item in paths.items():
        for method, operation in path_item.items():
            if not isinstance(operation, dict):
                continue
            assert "422" not in operation.get("responses", {}), (
                f"{method.upper()} {path} declares a 422 response"
            )

    # schemas must have ProblemDetails but not HTTPValidationError / ValidationError
    schemas = spec.get("components", {}).get("schemas", {})
    assert "ProblemDetails" in schemas, "ProblemDetails missing from components.schemas"
    assert "HTTPValidationError" not in schemas, (
        "HTTPValidationError still present in components.schemas"
    )
    assert "ValidationError" not in schemas, "ValidationError still present in components.schemas"

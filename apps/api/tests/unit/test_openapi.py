from __future__ import annotations

from collections.abc import Iterator

from fastapi import FastAPI
from fastapi.routing import APIRoute

from app.core.config import Settings
from app.core.openapi import operation_id
from app.main import create_app


def _make_app_no_db() -> FastAPI:
    settings = Settings(
        database_url="postgresql+psycopg://openapi:openapi@localhost:5432/openapi",
    )
    return create_app(settings=settings)


def _iter_api_routes(app: FastAPI) -> Iterator[APIRoute]:
    """Recursively yield all APIRoute objects from the app's router tree.

    FastAPI wraps included routers in _IncludedRouter objects; we need to
    traverse into them to find the real routes.
    """

    def _walk(routes: list[object]) -> Iterator[APIRoute]:
        for route in routes:
            if isinstance(route, APIRoute):
                yield route
            elif type(route).__name__ == "_IncludedRouter":
                orig = getattr(route, "original_router", None)
                if orig is not None:
                    yield from _walk(list(orig.routes))

    yield from _walk(list(app.routes))


def test_openapi__operationId等于路由函数名且全局唯一() -> None:
    app = _make_app_no_db()
    spec = app.openapi()

    # Build mapping from "METHOD:path" -> route.name by traversing all routes.
    route_names_by_key: dict[str, str] = {}
    for route in _iter_api_routes(app):
        for method in route.methods or set():
            key = f"{method.upper()}:{route.path}"
            route_names_by_key[key] = route.name

    # Verify every operationId in the spec equals the matching route's name.
    all_operation_ids: list[str] = []
    for path, path_item in spec.get("paths", {}).items():
        for http_method, operation in path_item.items():
            if not isinstance(operation, dict):
                continue
            if "operationId" not in operation:
                continue
            oid = operation["operationId"]
            all_operation_ids.append(oid)
            key = f"{http_method.upper()}:{path}"
            route_name = route_names_by_key.get(key)
            assert route_name is not None, f"No route found for {key}"
            assert oid == route_name, f"operationId '{oid}' != route.name '{route_name}' for {key}"

    # Assert uniqueness and non-empty.
    assert len(all_operation_ids) > 0, "No operations found in OpenAPI spec"
    assert len(all_operation_ids) == len(set(all_operation_ids)), (
        f"Duplicate operationIds: {all_operation_ids}"
    )


def test_openapi__含healthz与readyz() -> None:
    app = _make_app_no_db()
    spec = app.openapi()

    operation_ids: set[str] = set()
    for path_item in spec.get("paths", {}).values():
        for operation in path_item.values():
            if isinstance(operation, dict) and "operationId" in operation:
                operation_ids.add(operation["operationId"])

    assert "healthz" in operation_ids, f"healthz not in {operation_ids}"
    assert "readyz" in operation_ids, f"readyz not in {operation_ids}"


def test_operation_id__returns_route_name() -> None:
    # Verify operation_id returns the route's name for all routes.
    app = _make_app_no_db()
    routes = list(_iter_api_routes(app))
    assert len(routes) > 0, "No APIRoute objects found"
    for route in routes:
        assert operation_id(route) == route.name

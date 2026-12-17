from __future__ import annotations

from fastapi.routing import APIRoute


def operation_id(route: APIRoute) -> str:
    # Use the Python function name as operationId so generated clients have
    # readable, stable names that match the backend source (D11).
    return route.name

from __future__ import annotations

from typing import Any

from fastapi import FastAPI
from fastapi.openapi.utils import get_openapi
from fastapi.routing import APIRoute


def operation_id(route: APIRoute) -> str:
    # Use the Python function name as operationId so generated clients have
    # readable, stable names that match the backend source (D11).
    return route.name


def install_custom_openapi(app: FastAPI) -> None:
    """Replace app.openapi with a version that:

    1. Adds the ``ProblemDetails`` schema to ``components/schemas`` so that
       the error-response ``$ref`` entries in each operation are resolvable
       by the TypeScript client generator.
    2. Strips spurious 422 responses (validation failures return 400
       ``application/problem+json``; a 422 response type would be misleading).
    3. Removes the now-unused ``HTTPValidationError`` / ``ValidationError``
       component schemas.

    Caches the result in ``app.openapi_schema`` the same way FastAPI's default
    ``openapi()`` method does.
    """

    def _custom_openapi() -> dict[str, Any]:
        if app.openapi_schema is not None:
            return app.openapi_schema

        schema: dict[str, Any] = get_openapi(
            title=app.title,
            version=app.version,
            openapi_version=app.openapi_version,
            summary=app.summary,
            description=app.description,
            terms_of_service=app.terms_of_service,
            contact=app.contact,
            license_info=app.license_info,
            routes=app.routes,
            webhooks=app.webhooks.routes,
            tags=app.openapi_tags,
            servers=app.servers,
            separate_input_output_schemas=app.separate_input_output_schemas,
            external_docs=app.openapi_external_docs,
        )

        # Inject ProblemDetails schema so $ref entries in error responses resolve.
        # Import here to avoid a module-level circular dependency.
        from app.core.problem import ProblemDetails

        schemas_section = schema.setdefault("components", {}).setdefault("schemas", {})
        if "ProblemDetails" not in schemas_section:
            problem = ProblemDetails.model_json_schema(
                mode="serialization", ref_template="#/components/schemas/{model}"
            )
            # the models it nests are components too, not local $defs
            schemas_section.update(problem.pop("$defs", {}))
            schemas_section["ProblemDetails"] = problem

        # Remove 422 responses — validation failures return 400 problem+json here.
        for path_item in schema.get("paths", {}).values():
            for operation in path_item.values():
                if isinstance(operation, dict):
                    operation.get("responses", {}).pop("422", None)

        # Remove now-unused validation-error component schemas.
        schemas_section.pop("HTTPValidationError", None)
        schemas_section.pop("ValidationError", None)

        app.openapi_schema = schema
        return schema

    app.openapi = _custom_openapi  # type: ignore[method-assign]

from __future__ import annotations

import hashlib

from fastapi import Request, Response

from app.core.schemas import CamelModel


def is_cached(request: Request, etag: str) -> bool:
    """Whether the caller says it holds the response tagged `etag`."""
    candidates = request.headers.get("if-none-match", "").split(",")
    return any(value.strip().removeprefix("W/") == etag for value in candidates)


def cached_json(request: Request, payload: CamelModel, extra_headers: dict[str, str]) -> Response:
    """JSON response that every cache must revalidate, answering 304 while the body is unchanged."""
    body = payload.model_dump_json(by_alias=True).encode()
    etag = f'"{hashlib.sha256(body).hexdigest()}"'
    headers = {"ETag": etag, "Cache-Control": "no-cache", **extra_headers}
    if is_cached(request, etag):
        return Response(status_code=304, headers=headers)
    return Response(content=body, headers=headers, media_type="application/json")

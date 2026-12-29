"""Images in the authoring API. Every route here is the author's only (app.core.admin)."""

from __future__ import annotations

import uuid
from typing import Annotated

from fastapi import APIRouter, Depends, Request, Response
from sqlalchemy.ext.asyncio import AsyncSession

from app.content.media.schemas import AdminMedia
from app.content.media.service import MAX_FILE_BYTES, MediaService
from app.core.admin import AuthorRoute, require_author
from app.core.db.session import get_session
from app.core.errors import PayloadTooLargeError
from app.core.problem import problem_responses

media_router = APIRouter(
    prefix="/admin/media",
    route_class=AuthorRoute,
    dependencies=[Depends(require_author)],
    responses=problem_responses(400, 401, 403, 413, 503),
)


def _service(
    request: Request, session: Annotated[AsyncSession, Depends(get_session)]
) -> MediaService:
    state = request.app.state
    return MediaService(session, state.storage, state.clock)


Service = Annotated[MediaService, Depends(_service)]


async def _read_file(request: Request) -> bytes:
    """Counted as it arrives: a chunked body announces no length."""
    data = bytearray()
    async for chunk in request.stream():
        data += chunk
        if len(data) > MAX_FILE_BYTES:
            raise PayloadTooLargeError
    return bytes(data)


@media_router.put(
    "/{media_id}",
    status_code=201,
    responses={200: {"model": AdminMedia}, **problem_responses(409, 429)},
    openapi_extra={
        "requestBody": {
            "required": True,
            "content": {
                "application/octet-stream": {"schema": {"type": "string", "format": "binary"}}
            },
        }
    },
)
async def upload_admin_media(
    media_id: uuid.UUID, request: Request, service: Service, response: Response
) -> AdminMedia:
    media, created = await service.upload(media_id, await _read_file(request))
    if not created:
        response.status_code = 200
    return media

"""Images: the authoring API, each writer's own (app.core.admin), and the public address.

The public route reads no cookie and sets none (design D4).
"""

from __future__ import annotations

import asyncio
import uuid
from typing import Annotated

from fastapi import APIRouter, BackgroundTasks, Depends, Query, Request, Response
from sqlalchemy.ext.asyncio import AsyncSession
from starlette.types import Receive, Scope, Send

from app.content.caching import is_cached
from app.content.media.changes import clean_up, delete_in_turn, restore_in_turn
from app.content.media.schemas import AdminMedia, AdminMediaPage
from app.content.media.service import MAX_FILE_BYTES, MediaService, Reading
from app.core.admin import AuthorRoute, current_writer, require_author
from app.core.db.session import get_session
from app.core.errors import PayloadTooLargeError, RequestTimeoutError, TooManyRequestsError
from app.core.places import give_place_back
from app.core.problem import problem_responses

# how long the file of anyone but the site owner may take to arrive; the writing page gives up
# after as long
UPLOAD_SECONDS = 60
_BUSY_RETRY_SECONDS = 5

media_router = APIRouter(
    prefix="/admin/media",
    route_class=AuthorRoute,
    dependencies=[Depends(require_author)],
    responses=problem_responses(400, 401, 403, 413, 429, 503),
)


def media_service(request: Request, session: AsyncSession, owner_id: str | None) -> MediaService:
    state = request.app.state
    return MediaService(session, state.storage, state.clock, state.reader_memory, owner_id=owner_id)


def _author_service(
    request: Request, session: Annotated[AsyncSession, Depends(get_session)]
) -> MediaService:
    return media_service(request, session, current_writer(request).owner_id)


def _public_service(
    request: Request, session: Annotated[AsyncSession, Depends(get_session)]
) -> MediaService:
    """Readers have no account, and their login is never read. An image is public only when the
    published post that refers to it has the same owner as the image."""
    return media_service(request, session, None)


Service = Annotated[MediaService, Depends(_author_service)]
PublicService = Annotated[MediaService, Depends(_public_service)]

public_media_router = APIRouter(prefix="/media")

IMAGE_CONTENT: dict[str, object] = {
    content_type: {"schema": {"type": "string", "format": "binary"}}
    for content_type in ("image/jpeg", "image/png", "image/webp", "image/gif")
}


# the server waits for the connection to drain between messages, not inside one
_SEND_CHUNK_BYTES = 64 * 1024


class _ImageResponse(Response):
    """Sent a chunk at a time, so that the bytes stay counted until the connection has taken
    them; given back however the sending ends (design D38)."""

    def __init__(self, reading: Reading, headers: dict[str, str]) -> None:
        super().__init__(reading.data, media_type=reading.content_type, headers=headers)
        self._release = reading.release

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        try:
            await send(
                {
                    "type": "http.response.start",
                    "status": self.status_code,
                    "headers": self.raw_headers,
                }
            )
            for start in range(0, len(self.body), _SEND_CHUNK_BYTES):
                chunk = bytes(self.body[start : start + _SEND_CHUNK_BYTES])
                await send({"type": "http.response.body", "body": chunk, "more_body": True})
            await send({"type": "http.response.body", "body": b""})
        finally:
            self._release()


def private_image(reading: Reading) -> Response:
    """An image for one person's pages only, not yet public perhaps."""
    return _ImageResponse(
        reading,
        headers={
            "Cross-Origin-Resource-Policy": "same-origin",
            "X-Content-Type-Options": "nosniff",
        },
    )


async def _read_file(request: Request) -> bytes:
    """Counted as it arrives: a chunked body announces no length."""
    data = bytearray()
    async for chunk in request.stream():
        data += chunk
        if len(data) > MAX_FILE_BYTES:
            raise PayloadTooLargeError
    return bytes(data)


async def _upload_in_turn(
    request: Request,
    service: MediaService,
    session: AsyncSession,
    media_id: uuid.UUID,
    account: str,
) -> tuple[AdminMedia, bool]:
    """An upload of anyone but the site owner. The place is taken before the body is read, and
    the turn before `service` first asks for a database connection: who waits holds neither more
    than one file nor a connection that readers and the site owner need."""
    slots, work = request.app.state.upload_slots, request.app.state.image_work
    # outside the `try`: who got no place has none to give back
    if not slots.enter(account):
        raise TooManyRequestsError(
            "另一张图片还在上传，请稍后重试", _BUSY_RETRY_SECONDS, extra={"code": "upload_busy"}
        )
    try:
        try:
            async with asyncio.timeout(UPLOAD_SECONDS):
                data = await _read_file(request)
        except TimeoutError:
            raise RequestTimeoutError(
                "网速太慢，超时了", extra={"code": "upload_timeout"}
            ) from None
        async with work:
            try:
                return await service.upload(media_id, data)
            finally:
                # an upload that stored nothing still holds its connection and the pool's lock:
                # they go before the turn does, or the next upload would overlap this one
                await session.rollback()
    finally:
        slots.leave(account)


@media_router.get("")
async def list_admin_media(
    service: Service,
    page: Annotated[int, Query(ge=1)] = 1,
    page_size: Annotated[int, Query(ge=1, le=50)] = 10,
) -> AdminMediaPage:
    return await service.list_images(page=page, page_size=page_size)


@media_router.post(
    "/{media_id}/delete",
    status_code=204,
    response_class=Response,
    responses=problem_responses(404),
)
async def delete_admin_media(
    media_id: uuid.UUID, request: Request, service: Service, after: BackgroundTasks
) -> None:
    account, state = current_writer(request).owner_id, request.app.state
    if account is None:
        await service.delete(media_id)
        return
    give_place_back(request)  # image work has turns of its own
    await delete_in_turn(state, account, media_id, arrived=request.state.arrived)
    after.add_task(clean_up, state, account, media_id, if_deleted=True)


@media_router.post("/{media_id}/restore", responses=problem_responses(404, 410))
async def restore_admin_media(
    media_id: uuid.UUID, request: Request, service: Service, after: BackgroundTasks
) -> AdminMedia:
    account, state = current_writer(request).owner_id, request.app.state
    if account is None:
        return await service.restore(media_id)
    give_place_back(request)
    media = await restore_in_turn(state, account, media_id, arrived=request.state.arrived)
    after.add_task(clean_up, state, account, media_id, if_deleted=False)
    return media


@media_router.put(
    "/{media_id}",
    status_code=201,
    responses={200: {"model": AdminMedia}, **problem_responses(408, 409)},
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
    media_id: uuid.UUID,
    request: Request,
    service: Service,
    session: Annotated[AsyncSession, Depends(get_session)],  # the one `service` works in
    response: Response,
) -> AdminMedia:
    account = current_writer(request).owner_id
    if account is None:
        media, created = await service.upload(media_id, await _read_file(request))
    else:
        give_place_back(request)
        media, created = await _upload_in_turn(request, service, session, media_id, account)
    if not created:
        response.status_code = 200
    return media


@media_router.get(
    "/{media_id}/content",
    response_class=Response,
    responses={200: {"content": IMAGE_CONTENT}, **problem_responses(404)},
)
async def read_admin_media(
    media_id: uuid.UUID, service: Service, deleted: bool = False
) -> Response:
    """`deleted` is for the images page only: the writing preview leaves it out."""
    return private_image(await service.read_for_author(media_id, deleted=deleted))


def _public_headers(etag: str) -> dict[str, str]:
    return {"ETag": etag, "Cache-Control": "no-cache", "X-Content-Type-Options": "nosniff"}


async def _read_thumbnail(name: str, request: Request, service: MediaService) -> Response:
    media = await service.find_public_thumbnail(name)
    etag = f'"{media.id.hex}-thumb"'
    headers = _public_headers(etag)
    if is_cached(request, etag):
        return Response(status_code=304, headers=headers)
    state = request.app.state
    data = await service.read_thumbnail(media, state.reader_traffic, state.thumbnails)
    return Response(data, media_type="image/jpeg", headers=headers)


@public_media_router.get(
    "/{name}",
    response_class=Response,
    responses={
        200: {"content": IMAGE_CONTENT},
        304: {"description": "Not Modified"},
        **problem_responses(404, 429, 503),
    },
)
async def read_media(name: str, request: Request, service: PublicService) -> Response:
    if name.endswith("-thumb.jpg"):
        return await _read_thumbnail(name, request, service)
    media = await service.find_public(name)
    # the bytes under an id never change, so the id names them
    etag = f'"{media.id.hex}"'
    headers = _public_headers(etag)
    if is_cached(request, etag):
        return Response(status_code=304, headers=headers)
    reading = await service.read_public(media, request.app.state.reader_traffic)
    return _ImageResponse(reading, headers)

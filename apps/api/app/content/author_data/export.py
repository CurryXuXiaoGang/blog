"""The ZIP of a writer's own content, made as it is sent (design D8)."""

from __future__ import annotations

import json
import uuid
from collections.abc import AsyncGenerator, AsyncIterator, Iterator, Sequence
from contextlib import asynccontextmanager
from dataclasses import dataclass
from datetime import UTC, datetime
from zipfile import ZipFile, ZipInfo

from app.content.media.models import Media
from app.content.media.service import object_key
from app.content.models import Post, PostStatus, PostWorkingCopy
from app.core.quota import ByteBudget
from app.core.storage import ObjectStorage, StorageUnavailable

# the server waits for the connection to drain between messages, not inside one
_SEND_CHUNK_BYTES = 64 * 1024


@dataclass(frozen=True)
class Document:
    name: str
    data: bytes


def _time(value: datetime | None) -> str | None:
    return value.astimezone(UTC).isoformat() if value else None


def _markdown(
    version: Post | PostWorkingCopy,
    *,
    slug: str,
    status: str,
    published_at: datetime | None,
) -> bytes:
    head = {
        "title": version.title,
        "summary": version.summary,
        "slug": slug,
        "tags": version.tags,
        "language": version.language,
        "status": status,
        "publishedAt": _time(published_at),
        "updatedAt": _time(version.updated_at),
    }
    # each value as JSON, so that no title can break out of its line
    lines = "".join(
        f"{key}: {json.dumps(value, ensure_ascii=False)}\n" for key, value in head.items()
    )
    return f"---\n{lines}---\n\n{version.body_markdown}".encode()


def _edited(copy: PostWorkingCopy, post: Post, slug: str) -> bool:
    return (copy.slug, copy.title, copy.summary, copy.body_markdown, copy.tags, copy.language) != (
        slug,
        post.title,
        post.summary,
        post.body_markdown,
        post.tags,
        post.language,
    )


def documents(
    posts: Sequence[tuple[Post, str | None]],
    copies: Sequence[PostWorkingCopy],
    profile: dict[str, str | None],
) -> list[Document]:
    """The text files: each post as readers see or saw it, its edits not yet published beside it,
    the drafts, and the public profile."""
    unpublished: dict[uuid.UUID, PostWorkingCopy] = {copy.id: copy for copy in copies}
    found = []
    for post, current in posts:
        slug = current or str(post.id)
        copy = unpublished.pop(post.id, None)
        text = _markdown(post, slug=slug, status=post.status, published_at=post.published_at)
        found.append(Document(f"posts/{slug}.md", text))
        if copy and _edited(copy, post, slug):
            text = _markdown(
                copy, slug=copy.slug, status=post.status, published_at=post.published_at
            )
            found.append(Document(f"posts/{slug}.changes.md", text))
    for copy in unpublished.values():
        text = _markdown(copy, slug=copy.slug, status=PostStatus.DRAFT, published_at=None)
        found.append(Document(f"drafts/{copy.id}.md", text))
    text = json.dumps(profile, ensure_ascii=False, indent=2).encode()
    found.append(Document("profile.json", text))
    return found


@asynccontextmanager
async def image_bytes(
    storage: ObjectStorage, memory: ByteBudget, media: Media
) -> AsyncIterator[bytes]:
    """One image, counted among the bytes held for as long as it is used; StorageUnavailable
    when it cannot be had, a missing object included."""
    size = media.size_bytes
    if not await memory.acquire(size):
        raise StorageUnavailable
    try:
        data = await storage.get(object_key(media))
        if data is None:
            raise StorageUnavailable
        yield data
    finally:
        memory.release(size)


class _Pieces:
    """Where the ZIP is written: it cannot seek, so that nothing written is gone back to."""

    def __init__(self) -> None:
        self._pieces: list[bytes] = []

    def write(self, data: bytes) -> int:
        self._pieces.append(data)
        return len(data)

    def flush(self) -> None:
        pass

    def close(self) -> None:
        pass

    def drain(self) -> Iterator[bytes]:
        pieces, self._pieces = self._pieces, []
        for piece in pieces:
            for start in range(0, len(piece), _SEND_CHUNK_BYTES):
                yield piece[start : start + _SEND_CHUNK_BYTES]


def _entry(name: str, at: datetime) -> ZipInfo:
    entry = ZipInfo(name, date_time=at.timetuple()[:6])  # stored, not compressed
    entry.external_attr = 0o644 << 16
    return entry


async def zip_stream(
    texts: Sequence[Document],
    images: Sequence[Media],
    storage: ObjectStorage,
    memory: ByteBudget,
    at: datetime,
) -> AsyncGenerator[bytes]:
    """The archive a piece at a time, one image in memory at once.

    An image that cannot be read raises, before the directory that makes the file a ZIP is
    written: what was received cannot be opened, and is never a ZIP that only lacks something.
    """
    pieces = _Pieces()
    archive = ZipFile(pieces, "w")
    for text in texts:
        archive.writestr(_entry(text.name, at), text.data)
        for piece in pieces.drain():
            yield piece
    for media in images:
        try:
            async with image_bytes(storage, memory, media) as data:
                archive.writestr(_entry(f"images/{media.id.hex}.{media.ext}", at), data)
                for piece in pieces.drain():
                    yield piece
                # both are the image, or part of it; kept, it would stay beside the next one,
                # which is read once this one's bytes are given back
                del data, piece
        except StorageUnavailable:
            # the answer has started: nothing can be said, only the connection broken
            raise RuntimeError("export interrupted") from None
    archive.close()
    for piece in pieces.drain():
        yield piece

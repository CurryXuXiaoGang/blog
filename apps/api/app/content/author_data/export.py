"""The ZIP of a writer's own content, made as it is sent (design D8)."""

from __future__ import annotations

import hashlib
import json
import re
import uuid
from collections.abc import AsyncGenerator, AsyncIterator, Iterator, Sequence
from contextlib import asynccontextmanager
from dataclasses import dataclass
from datetime import UTC, datetime
from zipfile import ZipFile, ZipInfo

from app.content.media.models import Media
from app.content.media.service import object_key
from app.content.models import Post, PostStatus, PostWorkingCopy
from app.content.review.models import PostReview
from app.core.quota import ByteBudget
from app.core.storage import ObjectStorage, StorageUnavailable

# the server waits for the connection to drain between messages, not inside one
_SEND_CHUNK_BYTES = 64 * 1024
# past either, the archive needs zip64 records, which `length` does not reckon with
_MAX_SIZED_BYTES = 2**31 - 1
_MAX_SIZED_ENTRIES = 65535
# past this a part is not given: it is made by reading all before it again, which for a late part
# of a large archive can outlast the proxy's idle limit (fix-export-repeat-download design D20)
MAX_RANGED_BYTES = 64 * 1024**2
# no more digits than a file can have; int() refuses thousands of them
_RANGE = re.compile(r"bytes=([0-9]{0,18})-([0-9]{0,18})")


class RangeNotSatisfiable(Exception):
    """A range that holds none of the file."""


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
    review: PostReview | None = None,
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
    if review:
        head |= {"reviewState": review.state, "submittedAt": _time(review.submitted_at)}
        if review.reason is not None:
            head["reviewReason"] = review.reason
    # each value as JSON, so that no title or reason can break out of its line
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
    profile: dict[str, str | datetime | None],
    reviews: dict[uuid.UUID, PostReview],
) -> list[Document]:
    """The text files: each post as readers see or saw it, its edits not yet published beside it,
    the drafts, and the profile. A review is written on what was handed in: the edit where there
    is one, never what readers see beside it."""
    unpublished: dict[uuid.UUID, PostWorkingCopy] = {copy.id: copy for copy in copies}
    found = []
    for post, current in posts:
        slug = current or str(post.id)
        copy = unpublished.pop(post.id, None)
        edit = copy if copy and _edited(copy, post, slug) else None
        review = reviews.get(post.id)
        text = _markdown(
            post,
            slug=slug,
            status=post.status,
            published_at=post.published_at,
            review=None if edit else review,
        )
        found.append(Document(f"posts/{slug}.md", text))
        if edit:
            text = _markdown(
                edit,
                slug=edit.slug,
                status=post.status,
                published_at=post.published_at,
                review=review,
            )
            found.append(Document(f"posts/{slug}.changes.md", text))
    for copy in unpublished.values():
        text = _markdown(
            copy,
            slug=copy.slug,
            status=PostStatus.DRAFT,
            published_at=None,
            review=reviews.get(copy.id),
        )
        found.append(Document(f"drafts/{copy.id}.md", text))
    text = json.dumps(profile, ensure_ascii=False, indent=2, default=_time).encode()
    found.append(Document("profile.json", text))
    return found


def _image_name(media: Media) -> str:
    return f"images/{media.id.hex}.{media.ext}"


def digest(texts: Sequence[Document], images: Sequence[Media]) -> str:
    """Changes whenever what the archive holds does. An image's bytes never change under its id."""
    found = hashlib.sha256()
    parts = [str(len(texts)).encode()]
    for text in texts:
        parts += [text.name.encode(), text.data]
    for media in images:
        parts += [media.id.bytes, media.ext.encode(), str(media.size_bytes).encode()]
    for part in parts:
        # the length first, so that no two lists of parts read the same
        found.update(len(part).to_bytes(8))
        found.update(part)
    return found.hexdigest()


def length(texts: Sequence[Document], images: Sequence[Media]) -> int | None:
    """The bytes `zip_stream` will send, or None for an archive too big to say."""
    entries = [(text.name, len(text.data)) for text in texts]
    entries += [(_image_name(media), media.size_bytes) for media in images]
    # each stored entry: a local header (30) and a descriptor (16) around the data, and a
    # directory record (46), the name in both headers; then the end record (22)
    total = 22 + sum(92 + 2 * len(name.encode()) + size for name, size in entries)
    if total > _MAX_SIZED_BYTES or len(entries) > _MAX_SIZED_ENTRIES:
        return None
    return total


def ranged(length: int | None) -> bool:
    """Whether an archive of `length` bytes is also given in parts."""
    return length is not None and length <= MAX_RANGED_BYTES


def byte_range(header: str | None, length: int) -> tuple[int, int] | None:
    """The first and last byte a Range header asks for. None for the whole file, which also
    answers what is not understood and several ranges at once."""
    match = _RANGE.fullmatch(header or "")
    if match is None:
        return None
    first, last = match.groups()
    if not first:
        if not last:
            return None
        if not int(last):
            raise RangeNotSatisfiable
        return max(length - int(last), 0), length - 1
    start = int(first)
    end = int(last) if last else length - 1
    if last and end < start:
        return None
    if start >= length:
        raise RangeNotSatisfiable
    return start, min(end, length - 1)


async def part_of(stream: AsyncGenerator[bytes], start: int, end: int) -> AsyncGenerator[bytes]:
    """The bytes from `start` to `end`, both included; the stream is closed after the last."""
    position = 0
    try:
        async for piece in stream:
            first, position = position, position + len(piece)
            if position > start:
                yield piece[max(start - first, 0) : end + 1 - first]
            del piece  # it can be the image itself, which must not stay beside the next one
            if position > end:
                break
    finally:
        await stream.aclose()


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
        # the size is already promised to whoever asked, and other bytes would not fill it
        if data is None or len(data) != size:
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
                archive.writestr(_entry(_image_name(media), at), data)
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

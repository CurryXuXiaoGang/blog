"""Small pictures for the post list, made one at a time and kept in memory (design D2, D4, D17).

The only place that decodes pixels. What one picture may cost is bounded: in pixels, in processor
time, and, where the decoder does not come back in between, in how much a file may ask of it.
"""

from __future__ import annotations

import asyncio
import logging
import re
import time
import uuid
from collections import OrderedDict
from collections.abc import Awaitable, Callable
from functools import partial
from io import BytesIO
from typing import TYPE_CHECKING

from PIL import ExifTags, Image, ImageOps

# The one format below that Pillow does not load by itself: looked for and not there, it would
# load all the formats it knows.
from PIL import WebPImagePlugin as WebPImagePlugin

from app.content.media.webp_codes import Allowance, count_code_groups
from app.core.images import MAX_PIXELS, exif_orientation, read_image
from app.core.storage import StorageUnavailable

if TYPE_CHECKING:
    from app.content.media.service import Reading

SIZE = (360, 240)
MAX_THUMBNAIL_BYTES = 60 * 1024
# keeps one small picture within its time and memory bounds (design D24)
MAX_WEBP_PIXELS = 4_000_000
# Processor time of the decoding thread, so that a busy machine does not count against a picture.
CPU_SECONDS = 2.0
# of one JPEG; encoders write about ten
MAX_SCANS = 100
# of one WebP stream; the usual encoder writes at most 2600
MAX_CODE_GROUPS = 4096
# ids remembered as undecodable
MAX_FAILED = 1000

_QUALITIES = (80, 65, 50, 35, 20)
# frame headers other than baseline, extended and progressive (C0-C2)
_JPEG_OTHER_FRAMES = frozenset(range(0xC3, 0xD0)) - {0xC4, 0xC8, 0xCC}
_JPEG_SCAN_END = re.compile(rb"\xff[^\x00\xd0-\xd7\xff]")

logger = logging.getLogger(__name__)


class ThumbnailFailed(Exception):
    """The image cannot be turned into a small one, however often it is tried."""


class _TimedFile(BytesIO):
    """Refuses to be read once the thread has used its processor time."""

    def __init__(self, data: bytes, deadline: float) -> None:
        super().__init__(data)
        self._deadline = deadline

    def read(self, size: int | None = -1, /) -> bytes:
        _check_time(self._deadline)
        return super().read(size)


def _check_time(deadline: float) -> None:
    if time.thread_time() > deadline:
        raise TimeoutError("too much processor time")


def gets_thumbnail(ext: str, width: int, height: int) -> bool:
    """Whether an image of this format and size has a small picture."""
    return width * height <= (MAX_WEBP_PIXELS if ext == "webp" else MAX_PIXELS)


def render_thumbnail(data: bytes) -> bytes:
    """The middle of the picture as a small JPEG; raises for whatever cannot be decoded."""
    deadline = time.thread_time() + CPU_SECONDS
    picture = _cropped(data, deadline)
    if picture.mode == "I;16":
        # converted as it is, all but the darkest greys would come out white
        picture = picture.point(lambda grey: grey * (1 / 256)).convert("L")
        picture.info.pop("transparency", None)  # a 16-bit grey
    clear = picture.has_transparency_data
    # shrunk before it is laid on white: that takes less memory
    picture = ImageOps.fit(picture.convert("RGBA" if clear else "RGB"), SIZE)
    small = Image.new("RGB", SIZE, "white")
    small.paste(picture, mask=picture if clear else None)
    return _saved(small)


def _cropped(data: bytes, deadline: float) -> Image.Image:
    """The part of the picture that the small one shows, the right way up."""
    # only the parts that are the picture, whatever else was stored with it
    clean = read_image(data)
    orientation = exif_orientation(data)
    _check_time(deadline)
    _check_pixels(clean.ext, clean.width, clean.height)
    if clean.ext == "jpg":
        _check_jpeg(clean.data, deadline)
    elif clean.ext == "webp":
        _check_webp(clean.data, clean.width, clean.height, deadline)

    with Image.open(
        _TimedFile(clean.data, deadline), formats=("JPEG", "PNG", "WEBP", "GIF")
    ) as image:
        # a GIF's first frame can be larger than its screen
        _check_pixels(clean.ext, *image.size)
        image.draft("RGB", (SIZE[0], SIZE[0]))  # JPEG only; it may yet be turned on its side
        image.load()
        _check_time(deadline)
        if orientation != 1:
            image.getexif()[ExifTags.Base.Orientation] = orientation
            ImageOps.exif_transpose(image, in_place=True)
        width, height = image.size
        shown_width = min(width, -(-height * SIZE[0] // SIZE[1]))
        shown_height = min(height, -(-width * SIZE[1] // SIZE[0]))
        left, top = (width - shown_width) // 2, (height - shown_height) // 2
        return image.crop((left, top, left + shown_width, top + shown_height))


def _check_pixels(ext: str, width: int, height: int) -> None:
    if not gets_thumbnail(ext, width, height):
        raise ValueError("too many pixels")


def _check_jpeg(data: bytes, deadline: float) -> None:
    """`data` is what `read_image` wrote: segments without gaps, ending in an end mark."""
    scans = 0
    position = 2
    while (marker := data[position + 1]) != 0xD9:
        _check_time(deadline)
        if marker in _JPEG_OTHER_FRAMES:
            raise ValueError("not a JPEG that browsers show")
        position += 2 + int.from_bytes(data[position + 2 : position + 4])
        if marker == 0xDA:
            scans += 1
            if scans > MAX_SCANS:
                raise ValueError("too many JPEG scans")
            end = _JPEG_SCAN_END.search(data, position)
            assert end is not None
            position = end.start()


def _check_webp(data: bytes, width: int, height: int, deadline: float) -> None:
    allowance = Allowance(partial(_check_time, deadline))
    alpha = False
    position = 12
    while position < len(data):
        _check_time(deadline)
        kind = data[position : position + 4]
        length = int.from_bytes(data[position + 4 : position + 8], "little")
        payload = data[position + 8 : position + 8 + length]
        position += 8 + length + length % 2
        if kind == b"ALPH":
            if alpha:
                raise ValueError("more than one WebP alpha channel")
            alpha = True
            if not payload or payload[0] & 3 != 1:  # not compressed
                continue
            stream = payload[1:]
        elif kind == b"VP8L":
            stream = payload[5:]
        else:
            continue
        count_code_groups(stream, width, height, MAX_CODE_GROUPS, allowance)


def _saved(small: Image.Image) -> bytes:
    for quality in _QUALITIES:
        out = BytesIO()
        small.save(out, "JPEG", quality=quality)
        if out.tell() <= MAX_THUMBNAIL_BYTES:
            return out.getvalue()
    raise ValueError("the small picture takes too many bytes")


def _busy() -> StorageUnavailable:
    return StorageUnavailable(headers={"Cache-Control": "no-store"})


class Thumbnails:
    """Makes small pictures one at a time, and keeps the latest in memory."""

    def __init__(self, *, max_bytes: int = 16 * 1024**2, wait_seconds: float = 10) -> None:
        self._max_bytes = max_bytes
        self._wait_seconds = wait_seconds
        self._kept: OrderedDict[uuid.UUID, bytes] = OrderedDict()
        self._kept_bytes = 0
        self._failed: OrderedDict[uuid.UUID, None] = OrderedDict()
        self._turn = asyncio.Lock()
        # the loop holds tasks only weakly
        self._task: asyncio.Task[bytes | None] | None = None

    def cached(self, key: uuid.UUID) -> bytes | None:
        small = self._kept.get(key)
        if small is not None:
            self._kept.move_to_end(key)
        return small

    async def make(
        self, key: uuid.UUID, load: Callable[[], Awaitable[Reading | None]]
    ) -> bytes | None:
        """The small picture, from memory or made from what `load` gives; None when that is None.

        ThumbnailFailed when it cannot be decoded, StorageUnavailable when the queue is too long
        or there is no memory for it just now.
        """
        if (small := self._known(key)) is not None:
            return small
        try:
            async with asyncio.timeout(self._wait_seconds):
                await self._turn.acquire()
        except TimeoutError:
            raise _busy() from None
        # nothing is awaited until the task has the turn, so no cancelling can lose it
        try:
            if (small := self._known(key)) is not None:
                self._turn.release()
                return small
        except ThumbnailFailed:
            self._turn.release()
            raise
        task = self._task = asyncio.create_task(self._generate(key, load))
        # a reader who leaves does not stop the thread, so the turn goes on until it is done (D13)
        task.add_done_callback(self._finished)
        return await asyncio.shield(task)

    def _known(self, key: uuid.UUID) -> bytes | None:
        if key in self._failed:
            raise ThumbnailFailed
        return self.cached(key)

    def _finished(self, task: asyncio.Task[bytes | None]) -> None:
        self._task = None
        self._turn.release()
        if not task.cancelled():
            task.exception()  # seen, also when nobody waits for it any more

    async def _generate(
        self, key: uuid.UUID, load: Callable[[], Awaitable[Reading | None]]
    ) -> bytes | None:
        reading = await load()
        if reading is None:
            return None
        small: bytes | None = None
        out_of_memory = False
        try:
            small = await asyncio.to_thread(render_thumbnail, reading.data)
        except MemoryError:
            out_of_memory = True  # which says nothing about the picture
        except Exception:
            # raised below instead: this one's traceback would keep the decoded picture in memory
            pass
        finally:
            reading.release()
        if out_of_memory:
            raise _busy()
        if small is None:
            self._failed[key] = None
            if len(self._failed) > MAX_FAILED:
                self._failed.popitem(last=False)
            # here, and not where it is raised again: once, whether or not anybody still waits
            logger.warning("thumbnail not made: %s", key.hex)
            raise ThumbnailFailed
        self._keep(key, small)
        return small

    def _keep(self, key: uuid.UUID, small: bytes) -> None:
        self._kept[key] = small
        self._kept_bytes += len(small)
        while self._kept_bytes > self._max_bytes:
            _, dropped = self._kept.popitem(last=False)
            self._kept_bytes -= len(dropped)

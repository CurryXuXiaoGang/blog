"""What an uploaded file is, how big it is, and the same picture with nothing else in it.

No pixel is decoded: the container is walked, a whitelist of its parts is copied out and the rest
is dropped, along with whatever follows the end mark. The bytes are hostile, so every read is
bounded, every walk moves forward, and a file may be walked in only so many steps.
"""

from __future__ import annotations

import re
from collections.abc import Iterator
from dataclasses import dataclass
from typing import Literal

from app.core.errors import ValidationFailed
from app.core.schemas import FieldError

MAX_WIDTH = 1600
MAX_PIXELS = 8_000_000
MAX_GIF_SIDE = 4096
# Steps one walk of a file may take: a segment, chunk, block or directory entry is one each.
# A GIF is allowed more: a recording of 6000 small frames takes about 36 000 steps, and a 5 MB
# GIF of the usual 255-byte sub-blocks about 20 000 of its 86 000.
_BASE_STEPS = 10_000
_GIF_BASE_STEPS = 36_000
_BYTES_PER_STEP = 100

_MESSAGES = {
    "unsupported_type": "只支持 JPEG、PNG、WebP、GIF",
    "animated": "会动的图片只支持 GIF",
    "too_large_dimensions": "图片尺寸超出限制",
    "corrupt": "图片文件不完整",
}

_PNG_SIGNATURE = b"\x89PNG\r\n\x1a\n"
_PNG_KEPT = frozenset(b"IHDR PLTE IDAT IEND tRNS gAMA cHRM sRGB iCCP sBIT pHYs bKGD".split())
_PNG_END = b"\x00\x00\x00\x00IEND\xae\x42\x60\x82"
# frame headers: SOF0-SOF15 without DHT (C4), JPG (C8) and DAC (CC)
_JPEG_FRAMES = frozenset(range(0xC0, 0xD0)) - {0xC4, 0xC8, 0xCC}
_JPEG_TABLES = frozenset({0xC4, 0xDB, 0xDD})  # DHT, DQT, DRI
# in scan data FF is followed by 00 or a restart number; anything else ends the scan
_JPEG_MARKER = re.compile(rb"\xff[^\x00\xd0-\xd7\xff]")
_JPEG_FILL = re.compile(rb"\xff*")
_EXIF_PREFIX = b"Exif\x00\x00"


class OverAllowance(Exception):
    """The walks that share an allowance have used it up."""


@dataclass(frozen=True)
class CleanImage:
    ext: Literal["jpg", "png", "webp", "gif"]
    width: int
    height: int
    data: bytes


def clean_image(data: bytes, allowance: Iterator[int] | None = None) -> CleanImage:
    """Raises ValidationFailed, on field "file", for anything that may not be stored.

    With an `allowance`, shared among several pictures, each step is also taken from it, and
    OverAllowance raised once it is used up.
    """
    image = read_image(data, allowance)
    if image.ext == "gif":
        _check_gif_side(image.width, image.height)
    elif image.width > MAX_WIDTH or image.width * image.height > MAX_PIXELS:
        raise _refused("too_large_dimensions")
    return image


def read_image(data: bytes, allowance: Iterator[int] | None = None) -> CleanImage:
    """`clean_image` without the limit on the picture's size, for saying how big a refused one is.

    A GIF frame that reaches past `MAX_GIF_SIDE` is still refused while the file is walked.
    """
    if data.startswith(b"\xff\xd8\xff"):
        image = _jpeg(data, allowance)
    elif data.startswith(_PNG_SIGNATURE):
        image = _png(data, allowance)
    elif data.startswith(b"RIFF") and data[8:12] == b"WEBP":
        image = _webp(data, allowance)
    elif data.startswith((b"GIF87a", b"GIF89a")):
        image = _gif(data, allowance)
    else:
        raise _refused("unsupported_type")

    if not image.width or not image.height:
        raise _refused("corrupt")
    return image


def exif_orientation(data: bytes) -> int:
    """How the EXIF block says to turn the picture, 1 to 8; 1 (as it lies) if there is no telling.

    Never raises: a short slice reads as a small number or fails a comparison.
    """
    budget = _budget(data)
    try:
        if data.startswith(b"\xff\xd8\xff"):
            tiff = _jpeg_exif(data, budget)
        elif data.startswith(_PNG_SIGNATURE):
            tiff = _png_exif(data, budget)
        elif data.startswith(b"RIFF") and data[8:12] == b"WEBP":
            tiff = _webp_exif(data, budget)
        else:
            return 1
        # some writers keep the JPEG prefix inside the PNG or WebP block as well
        return _tiff_orientation(tiff.removeprefix(_EXIF_PREFIX), budget)
    except ValidationFailed:  # out of steps
        return 1


def _budget(
    data: bytes, base: int | None = None, allowance: Iterator[int] | None = None
) -> Iterator[int]:
    own = iter(range((base or _BASE_STEPS) + len(data) // _BYTES_PER_STEP))
    return own if allowance is None else _drawing_on(own, allowance)


def _drawing_on(own: Iterator[int], allowance: Iterator[int]) -> Iterator[int]:
    for step in own:
        if next(allowance, None) is None:
            raise OverAllowance
        yield step


def _step(budget: Iterator[int]) -> None:
    """A file that takes more steps than it is allowed is one that cannot be read."""
    if next(budget, None) is None:
        raise _refused("corrupt")


def _jpeg_exif(data: bytes, budget: Iterator[int]) -> bytes:
    """The first APP1 segment before the picture that holds EXIF, or nothing."""
    position = 2
    while data[position : position + 1] == b"\xff":
        _step(budget)
        fill = _JPEG_FILL.match(data, position)
        position = fill.end() if fill else position
        marker = data[position : position + 1]
        length = int.from_bytes(data[position + 1 : position + 3])
        if marker in (b"", b"\xd9", b"\xda") or length < 2:
            break
        payload = data[position + 3 : position + 1 + length]
        if marker == b"\xe1" and payload.startswith(_EXIF_PREFIX):
            return payload
        position += 1 + length
    return b""


def _png_exif(data: bytes, budget: Iterator[int]) -> bytes:
    position = len(_PNG_SIGNATURE)
    while position + 8 <= len(data):
        _step(budget)
        length = int.from_bytes(data[position : position + 4])
        if data[position + 4 : position + 8] == b"eXIf":
            return data[position + 8 : position + 8 + length]
        position += length + 12
    return b""


def _webp_exif(data: bytes, budget: Iterator[int]) -> bytes:
    position = 12
    while position + 8 <= len(data):
        _step(budget)
        length = int.from_bytes(data[position + 4 : position + 8], "little")
        if data[position : position + 4] == b"EXIF":
            return data[position + 8 : position + 8 + length]
        position += 8 + length + length % 2
    return b""


def _tiff_orientation(tiff: bytes, budget: Iterator[int]) -> int:
    """Tag 0x0112 of the first directory: one SHORT or LONG."""
    order: Literal["little", "big"]
    if tiff.startswith(b"II*\x00"):
        order = "little"
    elif tiff.startswith(b"MM\x00*"):
        order = "big"
    else:
        return 1

    def number(start: int, length: int) -> int:
        return int.from_bytes(tiff[start : start + length], order)

    directory = number(4, 4)
    for index in range(number(directory, 2)):
        _step(budget)
        entry = directory + 2 + 12 * index
        if entry + 12 > len(tiff):
            break
        if number(entry, 2) == 0x0112:
            size = {3: 2, 4: 4}.get(number(entry + 2, 2))
            if size is None or number(entry + 4, 4) != 1:
                break
            value = number(entry + 8, size)
            return value if 1 <= value <= 8 else 1
    return 1


def _refused(code: str) -> ValidationFailed:
    error = FieldError(field="file", code=code, message=_MESSAGES[code])
    return ValidationFailed([error.model_dump()])


def _take(data: bytes, start: int, length: int) -> bytes:
    """Exactly `length` bytes from `start`; a file that ends sooner is not complete."""
    if start + length > len(data):
        raise _refused("corrupt")
    return data[start : start + length]


def _jpeg(data: bytes, allowance: Iterator[int] | None) -> CleanImage:
    out = bytearray(b"\xff\xd8")
    size: tuple[int, int] | None = None
    scanned = False
    position = 2
    budget = _budget(data, allowance=allowance)
    while True:
        _step(budget)
        if _take(data, position, 1) != b"\xff":
            raise _refused("corrupt")
        fill = _JPEG_FILL.match(data, position)
        position = fill.end() if fill else position
        marker = _take(data, position, 1)[0]
        position += 1
        if marker == 0xD9:  # end of image
            break
        length = int.from_bytes(_take(data, position, 2))
        # 00 is not a marker; restarts and a second start have no place between segments
        if marker == 0x00 or 0xD0 <= marker <= 0xD8 or length < 2:
            raise _refused("corrupt")
        payload = _take(data, position + 2, length - 2)
        position += length

        kept: bytes | None = None
        if marker in _JPEG_TABLES:
            kept = payload
        elif marker in _JPEG_FRAMES:
            if size or len(payload) < 6:
                raise _refused("corrupt")
            size = int.from_bytes(payload[3:5]), int.from_bytes(payload[1:3])
            kept = payload
        elif marker == 0xDA:  # start of scan
            if not size:
                raise _refused("corrupt")
            kept = payload
        elif marker == 0xE0 and payload.startswith(b"JFIF\x00") and len(payload) >= 14:
            kept = payload[:12] + b"\x00\x00"  # without its thumbnail, a second picture
        elif marker == 0xE2 and payload.startswith(b"ICC_PROFILE\x00"):
            kept = payload
        elif marker == 0xEE and payload.startswith(b"Adobe") and len(payload) >= 12:
            kept = payload[:12]  # says how the colours are coded
        if kept is None:
            continue
        out += bytes([0xFF, marker]) + (len(kept) + 2).to_bytes(2) + kept

        if marker == 0xDA:
            end = _JPEG_MARKER.search(data, position)
            if not end:
                raise _refused("corrupt")
            out += data[position : end.start()]
            position = end.start()
            scanned = True

    if not size or not scanned:
        raise _refused("corrupt")
    out += b"\xff\xd9"
    return CleanImage("jpg", *size, bytes(out))


def _png(data: bytes, allowance: Iterator[int] | None) -> CleanImage:
    out = bytearray(_PNG_SIGNATURE)
    size: tuple[int, int] | None = None
    pixels = False
    position = len(_PNG_SIGNATURE)
    budget = _budget(data, allowance=allowance)
    while True:
        _step(budget)
        head = _take(data, position, 8)
        length, kind = int.from_bytes(head[:4]), head[4:]
        chunk = _take(data, position, length + 12)
        position += length + 12
        # the header comes first and only once, so the size checked is the size shown
        if (kind == b"IHDR") != (size is None) or (kind == b"IHDR" and length != 13):
            raise _refused("corrupt")
        if kind == b"IHDR":
            size = int.from_bytes(chunk[8:12]), int.from_bytes(chunk[12:16])
        elif kind == b"acTL":
            raise _refused("animated")
        elif kind == b"IDAT":
            pixels = True
        elif kind == b"IEND":
            break
        if kind in _PNG_KEPT:
            out += chunk

    if not size or not pixels:
        raise _refused("corrupt")
    out += _PNG_END
    return CleanImage("png", *size, bytes(out))


def _webp(data: bytes, allowance: Iterator[int] | None) -> CleanImage:
    end = 8 + int.from_bytes(data[4:8], "little")
    if end > len(data):
        raise _refused("corrupt")
    riff = data[:end]
    out = bytearray(b"RIFF\0\0\0\0WEBP")  # the length is written last
    canvas: tuple[int, int] | None = None
    size: tuple[int, int] | None = None
    position = 12
    budget = _budget(data, allowance=allowance)
    while position < end:
        _step(budget)
        head = _take(riff, position, 8)
        kind, length = head[:4], int.from_bytes(head[4:], "little")
        payload = _take(riff, position + 8, length)
        first = position == 12
        position += 8 + length + length % 2

        if kind in (b"ANIM", b"ANMF"):
            raise _refused("animated")
        if kind == b"VP8X":
            if not first or length != 10:
                raise _refused("corrupt")
            if payload[0] & 0x02:
                raise _refused("animated")
            canvas = (
                int.from_bytes(payload[4:7], "little") + 1,
                int.from_bytes(payload[7:], "little") + 1,
            )
            # only the colour profile and transparency flags stay: not EXIF, not XMP
            payload = bytes([payload[0] & 0x30, 0, 0, 0]) + payload[4:]
        elif kind in (b"VP8 ", b"VP8L"):
            if size:
                raise _refused("corrupt")
            size = _vp8_size(payload) if kind == b"VP8 " else _vp8l_size(payload)
        elif kind not in (b"ALPH", b"ICCP"):
            continue
        for part in (kind, head[4:], payload, bytes(length % 2)):
            out += part

    if not size or (canvas and canvas != size):
        raise _refused("corrupt")
    out[4:8] = (len(out) - 8).to_bytes(4, "little")
    return CleanImage("webp", *size, bytes(out))


def _vp8_size(payload: bytes) -> tuple[int, int]:
    header = _take(payload, 0, 10)
    if header[0] & 1 or header[3:6] != b"\x9d\x01\x2a":  # a still picture is a key frame
        raise _refused("corrupt")
    return (
        int.from_bytes(header[6:8], "little") & 0x3FFF,
        int.from_bytes(header[8:], "little") & 0x3FFF,
    )


def _vp8l_size(payload: bytes) -> tuple[int, int]:
    header = _take(payload, 0, 5)
    if header[0] != 0x2F:
        raise _refused("corrupt")
    bits = int.from_bytes(header[1:], "little")
    return (bits & 0x3FFF) + 1, (bits >> 14 & 0x3FFF) + 1


def _check_gif_side(width: int, height: int) -> None:
    if width > MAX_GIF_SIDE or height > MAX_GIF_SIDE:
        raise _refused("too_large_dimensions")


def _gif_table(data: bytes, position: int, packed: int) -> bytes:
    """The colour table a screen or frame says follows it, or nothing."""
    return _take(data, position, 3 * 2 ** ((packed & 7) + 1)) if packed & 0x80 else b""


def _gif_blocks(data: bytes, position: int, budget: Iterator[int]) -> tuple[bytes, int]:
    """The run of sub-blocks up to and including the empty one, as it lies in the file."""
    start = position
    while True:
        _step(budget)
        length = _take(data, position, 1)[0]
        position += length + 1
        if not length:
            return data[start:position], position


def _loop_count(blocks: bytes, budget: Iterator[int]) -> bytes:
    """The loop extension with its repeat count and nothing besides, or nothing at all."""
    identifier = blocks[:12]
    if identifier not in (b"\x0bNETSCAPE2.0", b"\x0bANIMEXTS1.0"):
        return b""
    position = len(identifier)
    while length := blocks[position]:
        _step(budget)
        if length == 3 and blocks[position + 1] == 1:
            return b"\x21\xff" + identifier + blocks[position : position + 4] + b"\x00"
        position += length + 1
    return b""


def _gif(data: bytes, allowance: Iterator[int] | None) -> CleanImage:
    screen = _take(data, 6, 7)
    width = int.from_bytes(screen[:2], "little")
    height = int.from_bytes(screen[2:4], "little")
    colours = _gif_table(data, 13, screen[4])
    out = bytearray(data[:6] + screen + colours)
    control = b""  # waits for the frame it describes
    framed = False
    position = 13 + len(colours)
    budget = _budget(data, _GIF_BASE_STEPS, allowance)
    while True:
        _step(budget)
        introducer = _take(data, position, 1)
        position += 1
        if introducer == b"\x3b":
            break
        if introducer == b"\x2c":  # a frame
            descriptor = _take(data, position, 9)
            left, top, frame_width, frame_height = (
                int.from_bytes(descriptor[i : i + 2], "little") for i in (0, 2, 4, 6)
            )
            # a frame reaching past the screen widens what a browser draws
            _check_gif_side(left + frame_width, top + frame_height)
            table = _gif_table(data, position + 9, descriptor[8])
            position += 9 + len(table)
            code_size = _take(data, position, 1)
            blocks, position = _gif_blocks(data, position + 1, budget)
            for part in (control, introducer, descriptor, table, code_size, blocks):
                out += part
            control = b""
            framed = True
        elif introducer == b"\x21":  # an extension
            label = _take(data, position, 1)
            blocks, position = _gif_blocks(data, position + 1, budget)
            if label == b"\xf9":  # graphic control: delay, disposal, transparent colour
                if len(blocks) != 6 or blocks[0] != 4:  # one sub-block of four bytes
                    raise _refused("corrupt")
                control = b"\x21\xf9" + blocks
            elif label == b"\x01":  # plain text takes its control block with it
                control = b""
            elif label == b"\xff":
                out += _loop_count(blocks, budget)
        else:
            raise _refused("corrupt")

    if not framed:
        raise _refused("corrupt")
    out += b"\x3b"
    return CleanImage("gif", width, height, bytes(out))

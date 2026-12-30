"""Small images built from bytes, plain but complete enough for a real decoder to open.

Nothing here is a photograph: every picture is one flat tone, and the location in the EXIF
block is made up.
"""

from __future__ import annotations

import struct
import zlib

EXIF_MARK = b"Exif\x00\x00"
COMMENT = b"sample comment"


def exif_tiff() -> bytes:
    """A TIFF block whose only content is a GPS directory with a latitude."""
    ifd0 = struct.pack("<H HHII I", 1, 0x8825, 4, 1, 26, 0)  # pointer to the GPS IFD at 26
    gps = struct.pack("<H HHI4s HHII I", 2, 1, 2, 2, b"N\x00", 2, 5, 3, 56, 0)
    latitude = struct.pack("<6I", 12, 1, 34, 1, 56, 1)
    return b"II*\x00" + struct.pack("<I", 8) + ifd0 + gps + latitude


def orientation_tiff(orientation: int, order: str = "<") -> bytes:
    """A TIFF block saying only which way up the picture was taken; `order` is "<" or ">"."""
    head = b"II*\x00" if order == "<" else b"MM\x00*"
    entry = struct.pack(f"{order}HHIHH", 0x0112, 3, 1, orientation, 0)  # one SHORT, padded
    return head + struct.pack(f"{order}IH", 8, 1) + entry + bytes(4)  # no next directory


def jpeg_segment(marker: int, payload: bytes) -> bytes:
    return bytes([0xFF, marker]) + struct.pack(">H", len(payload) + 2) + payload


def jpeg(
    w: int,
    h: int,
    *,
    exif_gps: bool = False,
    comment: bool = False,
    trailing: bytes = b"",
) -> bytes:
    """Baseline greyscale JPEG. Both Huffman tables hold one 1-bit code, so a block is 2 bits."""
    out = [b"\xff\xd8", jpeg_segment(0xE0, b"JFIF\x00\x01\x02\x00\x00\x01\x00\x01\x00\x00")]
    if exif_gps:
        out.append(jpeg_segment(0xE1, EXIF_MARK + exif_tiff()))
    if comment:
        out.append(jpeg_segment(0xFE, COMMENT))
    one_code = bytes([1] + [0] * 15 + [0])
    bits = 2 * ((w + 7) // 8) * ((h + 7) // 8)
    scan = bytes(bits // 8)
    if bits % 8:
        scan += bytes([(1 << (8 - bits % 8)) - 1])
    out += [
        jpeg_segment(0xDB, b"\x00" + b"\x01" * 64),
        jpeg_segment(0xC0, struct.pack(">BHHB", 8, h, w, 1) + b"\x01\x11\x00"),
        jpeg_segment(0xC4, b"\x00" + one_code),
        jpeg_segment(0xC4, b"\x10" + one_code),
        jpeg_segment(0xDA, b"\x01\x01\x00\x00\x3f\x00"),
        scan,
        b"\xff\xd9",
        trailing,
    ]
    return b"".join(out)


def png_chunk(kind: bytes, payload: bytes) -> bytes:
    crc = zlib.crc32(kind + payload)
    return struct.pack(">I", len(payload)) + kind + payload + struct.pack(">I", crc)


def png(
    w: int,
    h: int,
    *,
    text: bool = False,
    exif: bool = False,
    animated: bool = False,
) -> bytes:
    """8-bit greyscale PNG."""
    out = [b"\x89PNG\r\n\x1a\n", png_chunk(b"IHDR", struct.pack(">IIBBBBB", w, h, 8, 0, 0, 0, 0))]
    if text:
        out.append(png_chunk(b"tEXt", b"Comment\x00" + COMMENT))
    if exif:
        out.append(png_chunk(b"eXIf", exif_tiff()))
    if animated:
        out.append(png_chunk(b"acTL", struct.pack(">II", 1, 0)))
        out.append(png_chunk(b"fcTL", struct.pack(">IIIIIHHBB", 0, w, h, 0, 0, 1, 10, 0, 0)))
    out.append(png_chunk(b"IDAT", zlib.compress(bytes(w + 1) * h)))
    out.append(png_chunk(b"IEND", b""))
    return b"".join(out)


def riff_chunk(kind: bytes, payload: bytes) -> bytes:
    return kind + struct.pack("<I", len(payload)) + payload + b"\x00" * (len(payload) % 2)


def riff_webp(*chunks: bytes) -> bytes:
    body = b"WEBP" + b"".join(chunks)
    return b"RIFF" + struct.pack("<I", len(body)) + body


def vp8x(w: int, h: int, flags: int) -> bytes:
    size = (w - 1).to_bytes(3, "little") + (h - 1).to_bytes(3, "little")
    return riff_chunk(b"VP8X", bytes([flags, 0, 0, 0]) + size)


def vp8l(w: int, h: int) -> bytes:
    """Lossless bitstream of one colour: five one-symbol prefix codes, so pixels take no bits."""
    value, used = 0, 0

    def put(number: int, width: int) -> None:
        nonlocal value, used
        value |= number << used
        used += width

    put(w - 1, 14)
    put(h - 1, 14)
    put(0, 1 + 3)  # no alpha, version 0
    put(0, 3)  # no transform, no colour cache, one prefix code group
    for symbol in (128, 128, 128, 255, 0):  # green, red, blue, alpha, distance
        put(1, 1)  # simple code
        put(0, 1)  # one symbol
        put(1, 1)  # written in 8 bits
        put(symbol, 8)
    return riff_chunk(b"VP8L", b"\x2f" + value.to_bytes((used + 7) // 8, "little"))


def webp(w: int, h: int, *, exif: bool = False, animated: bool = False) -> bytes:
    if animated:
        frame = bytes(6) + (w - 1).to_bytes(3, "little") + (h - 1).to_bytes(3, "little")
        frame += (100).to_bytes(3, "little") + b"\x00" + vp8l(w, h)
        return riff_webp(
            vp8x(w, h, 0x02), riff_chunk(b"ANIM", bytes(6)), riff_chunk(b"ANMF", frame)
        )
    if exif:
        return riff_webp(vp8x(w, h, 0x08), vp8l(w, h), riff_chunk(b"EXIF", exif_tiff()))
    return riff_webp(vp8l(w, h))


def gif_blocks(payload: bytes) -> bytes:
    """Data sub-blocks with their terminator."""
    parts = [payload[i : i + 255] for i in range(0, len(payload), 255)]
    return b"".join(bytes([len(part)]) + part for part in parts) + b"\x00"


def gif(w: int, h: int, *, frames: int = 1, comment: bool = False) -> bytes:
    """A w x h screen; each frame paints one pixel. More than one frame loops for ever."""
    out = [b"GIF89a", struct.pack("<HHBBB", w, h, 0x80, 0, 0), b"\x00\x00\x00\xff\xff\xff"]
    if frames > 1:
        out.append(b"\x21\xff\x0bNETSCAPE2.0" + gif_blocks(b"\x01\x00\x00"))
    if comment:
        out.append(b"\x21\xfe" + gif_blocks(COMMENT))
    for index in range(frames):
        out.append(b"\x21\xf9\x04\x04\x0a\x00\x00\x00")
        out.append(b"\x2c" + struct.pack("<HHHHB", 0, 0, 1, 1, 0))
        # 3-bit codes, lowest bit first: clear (4), the pixel's colour, end (5)
        code = 4 | (index % 2) << 3 | 5 << 6
        out.append(b"\x02" + gif_blocks(code.to_bytes(2, "little")))
    out.append(b"\x3b")
    return b"".join(out)


def jpeg_oriented(orientation: int, order: str = "<") -> bytes:
    data = jpeg(16, 8)
    exif = jpeg_segment(0xE1, EXIF_MARK + orientation_tiff(orientation, order))
    return data[:2] + exif + data[2:]


def png_oriented(orientation: int, order: str = "<") -> bytes:
    data = png(4, 4)
    exif = png_chunk(b"eXIf", orientation_tiff(orientation, order))
    return data[:33] + exif + data[33:]  # after the signature and IHDR


def webp_oriented(orientation: int, order: str = "<") -> bytes:
    exif = riff_chunk(b"EXIF", orientation_tiff(orientation, order))
    return riff_webp(vp8x(5, 3, 0x08), vp8l(5, 3), exif)

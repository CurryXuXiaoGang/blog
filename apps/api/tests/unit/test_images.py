"""The upload's only look at a file: what it is, how big it is, and what is left out of it."""

from __future__ import annotations

import contextlib
import random
import struct
import tracemalloc
from collections.abc import Callable, Iterator

import pytest

from app.core import images
from app.core.errors import ValidationFailed
from app.core.images import clean_image, exif_orientation, read_image
from tests.image_samples import (
    COMMENT,
    EXIF_MARK,
    exif_tiff,
    gif,
    gif_blocks,
    jpeg,
    jpeg_oriented,
    jpeg_segment,
    orientation_tiff,
    png,
    png_chunk,
    png_oriented,
    riff_chunk,
    riff_webp,
    vp8l,
    vp8x,
    webp,
    webp_oriented,
)

MESSAGES = {
    "unsupported_type": "只支持 JPEG、PNG、WebP、GIF",
    "animated": "会动的图片只支持 GIF",
    "too_large_dimensions": "图片尺寸超出限制",
    "corrupt": "图片文件不完整",
}
SECRET = b"private words"


def refused(data: bytes) -> str:
    with pytest.raises(ValidationFailed) as caught:
        clean_image(data)
    assert caught.value.extra is not None
    errors = caught.value.extra["errors"]
    assert isinstance(errors, list)
    [error] = errors
    assert error == {"field": "file", "code": error["code"], "message": MESSAGES[error["code"]]}
    return str(error["code"])


def after_header(data: bytes, offset: int, extra: bytes) -> bytes:
    return data[:offset] + extra + data[offset:]


def jpeg_with(*segments: bytes) -> bytes:
    return after_header(jpeg(16, 8), 2, b"".join(segments))


def png_with(*chunks: bytes) -> bytes:
    return after_header(png(4, 4), 33, b"".join(chunks))  # signature + IHDR


def vp8(w: int, h: int) -> bytes:
    """Only the key frame header; nothing here decodes the picture."""
    return riff_chunk(b"VP8 ", b"\x10\x00\x00\x9d\x01\x2a" + struct.pack("<HH", w, h) + bytes(9))


@pytest.mark.parametrize(
    ("data", "ext", "width", "height"),
    [
        (jpeg(1600, 1200), "jpg", 1600, 1200),
        (png(800, 600), "png", 800, 600),
        (webp(640, 480), "webp", 640, 480),
        (webp(640, 480, exif=True), "webp", 640, 480),
        (riff_webp(vp8(320, 200)), "webp", 320, 200),
        (gif(300, 200), "gif", 300, 200),
        (b"GIF87a" + gif(3, 2)[6:], "gif", 3, 2),
        (png(1600, 5000), "png", 1600, 5000),
        (gif(4096, 4096), "gif", 4096, 4096),
    ],
)
def test_可接受的图片_各类型读出宽高(data: bytes, ext: str, width: int, height: int) -> None:
    image = clean_image(data)
    assert (image.ext, image.width, image.height) == (ext, width, height)


@pytest.mark.parametrize(
    "data",
    [jpeg(16, 8), png(4, 4), webp(5, 3), gif(3, 2), gif(3, 2, frames=3)],
)
def test_可接受的图片_没有附带信息时原样保留(data: bytes) -> None:
    assert clean_image(data).data == data


@pytest.mark.parametrize(
    ("data", "code"),
    [
        (b'<svg xmlns="http://www.w3.org/2000/svg"></svg>', "unsupported_type"),
        (b"plain text renamed to .jpg", "unsupported_type"),
        (b"", "unsupported_type"),
        (b"RIFF\x04\x00\x00\x00WAVE", "unsupported_type"),
        (png(4, 4, animated=True), "animated"),
        (webp(4, 4, animated=True), "animated"),
        (riff_webp(vp8x(4, 4, 0x02), vp8l(4, 4)), "animated"),
        (png(1601, 1), "too_large_dimensions"),
        (png(1600, 5001), "too_large_dimensions"),
        (jpeg(1601, 8), "too_large_dimensions"),
        (webp(1601, 1), "too_large_dimensions"),
        (gif(4097, 1), "too_large_dimensions"),
        (gif(1, 4097), "too_large_dimensions"),
        # a small screen with a frame that reaches past the limit
        (gif(1, 1).replace(struct.pack("<HHHH", 0, 0, 1, 1), struct.pack("<HHHH", 0, 0, 4097, 1)),
         "too_large_dimensions"),
        (png(0, 4), "corrupt"),
        (gif(0, 4), "corrupt"),
        # a second header must not replace the size that was checked
        (png_with(png_chunk(b"IHDR", struct.pack(">IIBBBBB", 9000, 9000, 8, 0, 0, 0, 0))),
         "corrupt"),
        (jpeg_with(jpeg_segment(0xC0, struct.pack(">BHHB", 8, 9000, 9000, 1) + b"\x01\x11\x00")),
         "corrupt"),
        (riff_webp(vp8x(4, 4, 0), vp8l(9000, 9000)), "corrupt"),
        (riff_webp(vp8l(4, 4), vp8l(9000, 9000)), "corrupt"),
        (riff_webp(vp8x(4, 4, 0)), "corrupt"),
        (b"\xff\xd8\xff\xd9", "corrupt"),
        (b"GIF89a\x01\x00\x01\x00\x00\x00\x00\x3b", "corrupt"),
    ],
)  # fmt: skip
def test_可接受的图片_拒绝SVG文本动画与超尺寸(data: bytes, code: str) -> None:
    assert refused(data) == code


def test_去掉附带信息_输出不含EXIF文本块注释和尾部数据() -> None:
    trailing = b"after the end " + SECRET
    samples = [
        jpeg(16, 8, exif_gps=True, comment=True, trailing=trailing),
        jpeg_with(
            jpeg_segment(0xE1, b"http://ns.adobe.com/xap/1.0/\x00" + SECRET),  # XMP
            jpeg_segment(0xED, b"Photoshop 3.0\x00" + SECRET),  # IPTC
            jpeg_segment(0xE2, b"MPF\x00" + SECRET),
            jpeg_segment(0xE0, b"JFXX\x00" + SECRET),
            jpeg_segment(0xEE, b"other" + SECRET),
        ),
        png(4, 4, text=True, exif=True) + trailing,
        png_with(
            png_chunk(b"iTXt", b"XML:com.adobe.xmp\x00\x00\x00\x00\x00" + SECRET),
            png_chunk(b"zTXt", SECRET),
            png_chunk(b"tIME", bytes(7)),
            png_chunk(b"prVt", SECRET),
        ),
        png(4, 4)[:-12] + png_chunk(b"IEND", SECRET),
        webp(5, 3, exif=True) + trailing,
        riff_webp(vp8x(5, 3, 0x0C), vp8l(5, 3), riff_chunk(b"XMP ", SECRET)),
        riff_webp(vp8x(5, 3, 0), vp8l(5, 3), riff_chunk(b"JUNK", SECRET)),
        gif(3, 2, comment=True) + trailing,
        after_header(gif(3, 2), 19, b"\x21\xff\x0bXMP DataXMP" + gif_blocks(SECRET)),
        after_header(gif(3, 2), 19, b"\x21\x01" + gif_blocks(SECRET)),  # plain text
        after_header(gif(3, 2), 19, b"\x21\xff\x0bNETSCAPE2.0" + gif_blocks(SECRET)),
    ]
    for data in samples:
        out = clean_image(data).data
        for mark in (SECRET, COMMENT, EXIF_MARK, exif_tiff(), b"Exif", b"EXIF", b"XMP"):
            assert mark not in out, (data[:4], mark)
        assert clean_image(out).data == out


def test_去掉附带信息_缩略图和JFIF之外的尾巴也去掉() -> None:
    jfif = b"JFIF\x00\x01\x02\x00\x00\x01\x00\x01\x01\x01" + b"rgb" + SECRET
    adobe = b"Adobe\x00\x64\x00\x00\x00\x00\x00"
    data = jpeg(16, 8)
    start = data.index(b"\xff\xdb")
    out = clean_image(
        b"\xff\xd8" + jpeg_segment(0xE0, jfif) + jpeg_segment(0xEE, adobe + SECRET) + data[start:]
    ).data
    plain = jpeg_segment(0xE0, jfif[:12] + b"\x00\x00")
    assert out == b"\xff\xd8" + plain + jpeg_segment(0xEE, adobe) + data[start:]


def test_去掉附带信息_颜色配置和透明度保留() -> None:
    icc_jpeg = jpeg_segment(0xE2, b"ICC_PROFILE\x00\x01\x01profile")
    assert icc_jpeg in clean_image(jpeg_with(icc_jpeg)).data

    kept = [b"PLTE", b"tRNS", b"gAMA", b"cHRM", b"sRGB", b"iCCP", b"sBIT", b"pHYs", b"bKGD"]
    chunks = [png_chunk(kind, b"value") for kind in kept]
    assert clean_image(png_with(*chunks)).data == png_with(*chunks)

    data = riff_webp(
        vp8x(5, 3, 0x3C),
        riff_chunk(b"ICCP", b"profile"),
        riff_chunk(b"ALPH", b"alpha"),
        vp8l(5, 3),
        riff_chunk(b"EXIF", exif_tiff()),
    )
    assert clean_image(data).data == riff_webp(
        vp8x(5, 3, 0x30),
        riff_chunk(b"ICCP", b"profile"),
        riff_chunk(b"ALPH", b"alpha"),
        vp8l(5, 3),
    )


def test_去掉附带信息_JPEG扫描数据里的填充与重启标记保留() -> None:
    data = jpeg(16, 8)[:-2] + b"\xff\x00\xff\xd0\x00\xff\xff\xd9"
    assert clean_image(data).data == data


@pytest.mark.parametrize("name", [b"NETSCAPE2.0", b"ANIMEXTS1.0"])
@pytest.mark.parametrize("buffering_first", [True, False])
def test_去掉附带信息_两种循环扩展都只留循环次数(name: bytes, buffering_first: bool) -> None:
    identifier = b"\x0b" + name
    count = b"\x03\x01\x07\x00"  # loop seven times
    buffering = b"\x05\x02\x00\x00\x01\x00"
    blocks = [buffering, count] if buffering_first else [count, buffering]
    comment = bytes([len(SECRET)]) + SECRET
    extension = b"\x21\xff" + identifier + b"".join(blocks) + comment + b"\x00"
    out = clean_image(after_header(gif(3, 2), 19, extension)).data
    assert out == after_header(gif(3, 2), 19, b"\x21\xff" + identifier + count + b"\x00")


def many(part: bytes) -> bytes:
    """About a megabyte of one tiny part over and over."""
    return part * ((1 << 20) // len(part))


@pytest.mark.parametrize(
    "data",
    [
        jpeg(8, 8)[:-2] + many(b"\xff\xda\x00\x02") + b"\xff\xd9",
        after_header(jpeg(8, 8), 2, many(b"\xff\xdb\x00\x02")),
        png(1, 1)[:-12] + many(png_chunk(b"IDAT", b"")) + png_chunk(b"IEND", b""),
        riff_webp(many(riff_chunk(b"ALPH", b"")), vp8l(4, 4)),
        gif(1, 1)[:-2] + many(b"\x01a") + b"\x00\x3b",
        after_header(gif(1, 1), 19, b"\x21\xfe" + many(b"\x01a") + b"\x00"),
        after_header(gif(1, 1), 19, b"\x21\xff\x0bNETSCAPE2.0" + many(b"\x01a") + b"\x00"),
    ],
    ids=["jpeg-scans", "jpeg-tables", "png-chunks", "webp-chunks", "gif-frame", "gif-comment",
         "gif-loop"],
)  # fmt: skip
def test_海量小段_内存用量不随段数膨胀(data: bytes, monkeypatch: pytest.MonkeyPatch) -> None:
    # with the limit on steps out of the way, so that the whole of each file is still walked
    monkeypatch.setattr(images, "_BASE_STEPS", 10_000_000)
    monkeypatch.setattr(images, "_GIF_BASE_STEPS", 10_000_000, raising=False)
    tracemalloc.start()
    try:
        clean_image(data)
        peak = tracemalloc.get_traced_memory()[1]
    finally:
        tracemalloc.stop()
    # the output and one copy of it; a Python object for every part would be twenty times the input
    assert peak < 8 * len(data), f"{peak / len(data):.1f} times the input"


def test_去掉附带信息_动图仍是3帧并循环() -> None:
    out = clean_image(gif(3, 2, frames=3, comment=True)).data
    assert out == gif(3, 2, frames=3)
    assert out.count(b"\x21\xf9\x04") == 3
    assert b"NETSCAPE2.0\x03\x01\x00\x00\x00" in out


EVERY_KIND = [
    jpeg(16, 8, exif_gps=True, comment=True),
    png(4, 4, text=True, exif=True),
    webp(5, 3, exif=True),
    riff_webp(vp8(32, 20)),
    gif(3, 2, frames=3, comment=True),
]


@pytest.mark.parametrize("data", EVERY_KIND)
def test_截断的文件_报corrupt而不是500(data: bytes) -> None:
    for length in range(len(data)):
        # twelve bytes are enough to know the type; before that it may still be unknown
        expected = ("corrupt",) if length >= 12 else ("corrupt", "unsupported_type")
        assert refused(data[:length]) in expected, length


@pytest.mark.parametrize("data", EVERY_KIND + [png(4, 4, animated=True), webp(4, 4, animated=True)])
def test_改坏的字节_只会被拒绝或照常处理(data: bytes) -> None:
    rng = random.Random(0)
    for _ in range(4000):
        broken = bytearray(data)
        for _ in range(rng.randint(1, 4)):
            position = rng.randrange(len(broken))
            broken[position] = rng.choice([0, 1, 0x3B, 0x7F, 0xFF, rng.randrange(256)])
        with contextlib.suppress(ValidationFailed):
            clean_image(bytes(broken))


ORIENTED = [jpeg_oriented, png_oriented, webp_oriented]


@pytest.mark.parametrize("order", ["<", ">"], ids=["little-endian", "big-endian"])
@pytest.mark.parametrize("make", ORIENTED)
def test_图片按现有规则处理_读出拍摄方向(make: Callable[[int, str], bytes], order: str) -> None:
    for orientation in range(1, 9):
        assert exif_orientation(make(orientation, order)) == orientation


@pytest.mark.parametrize("make", ORIENTED)
def test_图片按现有规则处理_清理后不再带拍摄方向(make: Callable[[int], bytes]) -> None:
    assert exif_orientation(clean_image(make(6)).data) == 1


@pytest.mark.parametrize(
    "data",
    [
        jpeg_with(
            jpeg_segment(0xE1, b"http://ns.adobe.com/xap/1.0/\x00" + SECRET),
            jpeg_segment(0xE1, EXIF_MARK + orientation_tiff(6)),
        ),
        jpeg_with(b"\xff\xff" + jpeg_segment(0xE1, EXIF_MARK + orientation_tiff(6))),
        png(4, 4)[:-12] + png_chunk(b"eXIf", orientation_tiff(6)) + png_chunk(b"IEND", b""),
        riff_webp(vp8l(5, 3), riff_chunk(b"EXIF", EXIF_MARK + orientation_tiff(6))),
        riff_webp(riff_chunk(b"JUNK", b"odd"), riff_chunk(b"EXIF", orientation_tiff(6))),
    ],
    ids=["jpeg-after-xmp", "jpeg-fill-bytes", "png-after-pixels", "webp-prefixed", "webp-padded"],
)
def test_图片按现有规则处理_拍摄方向不在开头也读得出(data: bytes) -> None:
    assert exif_orientation(data) == 6


def bad_tiffs() -> dict[str, bytes]:
    good = orientation_tiff(6)
    return {
        "empty": b"",
        "unknown-order": b"XX" + good[2:],
        "not-tiff": b"II+\x00" + good[4:],
        "directory-past-end": good[:4] + struct.pack("<I", 0xFFFFFFFF) + good[8:],
        "directory-at-end": good[:4] + struct.pack("<I", len(good)) + good[8:],
        "entry-cut-short": good[:18],
        "count-without-entries": good[:8] + struct.pack("<H", 0xFFFF),
        "no-orientation-tag": exif_tiff(),
        "value-zero": orientation_tiff(0),
        "value-nine": orientation_tiff(9),
        "text-type": good[:12] + struct.pack("<H", 2) + good[14:],
        "two-values": good[:14] + struct.pack("<I", 2) + good[18:],
    }


@pytest.mark.parametrize("tiff", bad_tiffs().values(), ids=bad_tiffs().keys())
def test_图片按现有规则处理_读不出的拍摄方向按正常算(tiff: bytes) -> None:
    samples = [
        jpeg_with(jpeg_segment(0xE1, EXIF_MARK + tiff)),
        png_with(png_chunk(b"eXIf", tiff)),
        riff_webp(vp8l(5, 3), riff_chunk(b"EXIF", tiff)),
    ]
    for data in samples:
        assert exif_orientation(data) == 1


@pytest.mark.parametrize(
    "data",
    [jpeg(16, 8), png(4, 4), webp(5, 3), gif(3, 2), b"", b"text", b"\xff\xd8\xff",
     b"\xff\xd8\xff\xe1\x00\x00", b"\x89PNG\r\n\x1a\n\xff\xff\xff\xffeXIf",
     b"RIFF\xff\xff\xff\xffWEBPEXIF\xff\xff\xff\xff"],
)  # fmt: skip
def test_图片按现有规则处理_没有拍摄方向按正常算(data: bytes) -> None:
    assert exif_orientation(data) == 1


@pytest.mark.parametrize("order", ["<", ">"], ids=["little-endian", "big-endian"])
@pytest.mark.parametrize("make", ORIENTED)
def test_图片按现有规则处理_拍摄方向遇截断和改坏的字节不出错(
    make: Callable[[int, str], bytes], order: str
) -> None:
    data = make(6, order)
    for length in range(len(data)):
        assert exif_orientation(data[:length]) in (1, 6), length
    rng = random.Random(0)
    for _ in range(4000):
        broken = bytearray(data)
        for _ in range(rng.randint(1, 4)):
            position = rng.randrange(len(broken))
            broken[position] = rng.choice([0, 1, 0x3B, 0x7F, 0xFF, rng.randrange(256)])
        assert 1 <= exif_orientation(bytes(broken)) <= 8


def test_图片按现有规则处理_超宽图仍读得出尺寸() -> None:
    image = read_image(png(1601, 10))
    assert (image.ext, image.width, image.height) == ("png", 1601, 10)
    assert read_image(png(1600, 5001)).height == 5001
    assert read_image(gif(4097, 1)).width == 4097
    assert read_image(png(4, 4, text=True)).data == png(4, 4)
    with pytest.raises(ValidationFailed):
        read_image(png(0, 4))


# A file may be walked in only so many steps: 10 000, and one more for every 100 bytes.


def crowded(part: bytes, count: int = 20_000) -> bytes:
    return part * count


# a GIF may be walked in more steps: a long recording has many small frames
GIF_CROWD = 50_000


@pytest.mark.parametrize(
    "data",
    [
        after_header(jpeg(8, 8), 2, crowded(b"\xff\xdb\x00\x02")),
        jpeg(8, 8)[:-2] + crowded(b"\xff\xda\x00\x02") + b"\xff\xd9",
        png(1, 1)[:-12] + crowded(png_chunk(b"tEXt", b"")) + png_chunk(b"IEND", b""),
        png(1, 1)[:-12] + crowded(png_chunk(b"IDAT", b"")) + png_chunk(b"IEND", b""),
        riff_webp(crowded(riff_chunk(b"JUNK", b"")), vp8l(4, 4)),
        gif(1, 1)[:-2] + crowded(b"\x01a", GIF_CROWD) + b"\x00\x3b",
        after_header(gif(1, 1), 19, b"\x21\xfe" + crowded(b"\x01a", GIF_CROWD) + b"\x00"),
        after_header(
            gif(1, 1), 19, b"\x21\xff\x0bNETSCAPE2.0" + crowded(b"\x01a", GIF_CROWD) + b"\x00"
        ),
        after_header(gif(1, 1), 19, crowded(b"\x21\xfe\x00")),
    ],
    ids=["jpeg-tables", "jpeg-scans", "png-chunks", "png-pixel-chunks", "webp-chunks",
         "gif-sub-blocks", "gif-comment", "gif-loop", "gif-extensions"],
)  # fmt: skip
def test_图片按现有规则处理_分段过多按读不了拒绝(data: bytes) -> None:
    assert refused(data) == "corrupt"
    assert exif_orientation(data) == 1


@pytest.mark.parametrize(
    ("data", "base"),
    [
        (gif(1, 1)[:-2] + b"\x01a" * 500_000 + b"\x00\x3b", 36_000),
        (png(1, 1)[:-12] + png_chunk(b"tEXt", b"") * 100_000 + png_chunk(b"IEND", b""), 10_000),
    ],
    ids=["gif", "png"],
)
def test_图片按现有规则处理_超过步数就停下不走完(
    monkeypatch: pytest.MonkeyPatch, data: bytes, base: int
) -> None:
    taken = 0
    real = images._step

    def counted(budget: Iterator[int]) -> None:
        nonlocal taken
        taken += 1
        real(budget)

    monkeypatch.setattr(images, "_step", counted)

    with pytest.raises(ValidationFailed):
        read_image(data)

    assert taken == base + len(data) // 100 + 1


def test_图片按现有规则处理_极小帧很多子块很少也计步数() -> None:
    """20 000 frames of no sub-blocks: each takes only a step of the outer walk and one more."""
    frame = b"\x2c" + bytes(4) + b"\x01\x00\x01\x00\x00\x02\x00"
    data = after_header(gif(1, 1), 19, frame * 20_000)

    assert refused(data) == "corrupt"


def test_图片按现有规则处理_方向标记排在太多空段之后() -> None:
    exif = jpeg_segment(0xE1, EXIF_MARK + orientation_tiff(6))

    assert exif_orientation(jpeg_with(b"\xff\xdb\x00\x02" * 20_000, exif)) == 1


def test_图片按现有规则处理_EXIF目录项也计步数() -> None:
    """The orientation is the last of more entries than the file may be walked through."""
    entry = struct.pack("<HHIHH", 0x0100, 3, 1, 1, 0)
    last = struct.pack("<HHIHH", 0x0112, 3, 1, 6, 0)
    count = 20_000
    tiff = b"II*\x00" + struct.pack("<IH", 8, count) + entry * (count - 1) + last + bytes(4)

    assert exif_orientation(png_with(png_chunk(b"eXIf", tiff))) == 1


def _large_gif(block: int) -> bytes:
    """About 5 MB of picture data in sub-blocks of `block` bytes."""
    part = bytes([block]) + bytes(block)
    return gif(1600, 1200)[:-2] + part * (5_000_000 // len(part)) + b"\x00\x3b"


def _restarts(scan: bytes) -> bytes:
    return jpeg(16, 8)[:-2] + scan + b"\xff\xd9"


NORMAL = {
    # 255 is what encoders write; the second leaves room for one that writes less
    "gif-5MB": _large_gif(255),
    "gif-5MB-small-blocks": _large_gif(100),
    "gif-500-frames": gif(3, 2, frames=500),
    # a terminal recording: 4 minutes at 25 frames a second, or 10 minutes at 10
    "gif-6000-frames": gif(3, 2, frames=6000),
    "png-5MB-1KB-chunks": png(4, 4)[:-12]
    + png_chunk(b"IDAT", bytes(1024)) * 4_800
    + png_chunk(b"IEND", b""),
    "jpeg-fill-and-restarts": _restarts((bytes(200) + b"\xff\x00\xff\xd0\xff\xff\x00") * 20_000),
    "jpeg-progressive": _restarts((jpeg_segment(0xC4, bytes(20)) + jpeg_segment(0xDA, bytes(6))
                                   + bytes(1000)) * 30),
    "webp-5MB": riff_webp(vp8l(5, 3), riff_chunk(b"JUNK", bytes(5_000_000))),
}  # fmt: skip


@pytest.mark.parametrize("data", NORMAL.values(), ids=NORMAL.keys())
def test_图片按现有规则处理_分段多的正常图片照收(data: bytes) -> None:
    clean_image(data)

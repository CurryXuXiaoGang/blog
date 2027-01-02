"""The small pictures of the post list, made one at a time and kept in memory."""

from __future__ import annotations

import asyncio
import random
import subprocess
import sys
import threading
import time
import uuid
from collections.abc import Awaitable, Callable
from datetime import UTC, datetime, timedelta
from io import BytesIO
from itertools import count
from typing import Any, cast

import pytest
from PIL import ExifTags, Image, ImageFile
from sqlalchemy.ext.asyncio import AsyncSession

from app.content.media import thumbnails, webp_codes
from app.content.media.models import Media
from app.content.media.service import MediaService, Reading
from app.content.media.thumbnails import ThumbnailFailed, Thumbnails, render_thumbnail
from app.core.errors import TooManyRequestsError
from app.core.quota import ByteBudget, DailyByteCounter, day_start
from app.core.storage import ObjectStorage, StorageUnavailable

RED, BLUE, WHITE = (255, 0, 0), (0, 0, 255), (255, 255, 255)


def _encoded(image: Image.Image, kind: str, **options: Any) -> bytes:
    out = BytesIO()
    image.save(out, kind, **options)
    return out.getvalue()


def _halves(width: int, height: int, left: Any, right: Any, mode: str = "RGB") -> Image.Image:
    image = Image.new(mode, (width, height), right)
    image.paste(left, (0, 0, width // 2, height))
    return image


def _noise(width: int, height: int, colours: int = 256) -> Image.Image:
    """The same every time; a small random tile repeated, which is quick to make."""
    tile = bytes(value % colours for value in random.Random(1).randbytes(199 * 211 * 3))
    image = Image.new("RGB", (width, height))
    patch = Image.frombytes("RGB", (199, 211), tile)
    for left in range(0, width, 199):
        for top in range(0, height, 211):
            image.paste(patch, (left, top))
    return image


def _patchwork() -> Image.Image:
    """A picture of several parts."""
    shade = Image.linear_gradient("L").resize((512, 512))
    shade.paste(_noise(512, 256, 7).convert("L"), (0, 0))
    shade.paste(_noise(256, 256).convert("L"), (256, 256))
    return shade


def _opened(small: bytes) -> Image.Image:
    assert len(small) <= 60 * 1024
    image = Image.open(BytesIO(small))
    assert image.format == "JPEG"
    assert image.size == (360, 240)
    return image.convert("RGB")


def _near(image: Image.Image, at: tuple[int, int], colour: tuple[int, int, int]) -> bool:
    pixel = image.getpixel(at)
    assert isinstance(pixel, tuple)
    return all(abs(got - wanted) < 40 for got, wanted in zip(pixel, colour, strict=True))


@pytest.fixture
def decodes(monkeypatch: pytest.MonkeyPatch) -> list[object]:
    """Every decoding of pixels that was started."""
    started: list[object] = []
    monkeypatch.setattr(ImageFile.ImageFile, "load", lambda image: started.append(image))
    return started


def test_小图地址__读取_四种格式都是360x240的JPEG() -> None:
    _opened(render_thumbnail(_encoded(_noise(1600, 1200), "PNG")))
    _opened(render_thumbnail(_encoded(_noise(600, 2400), "JPEG")))

    frames = [Image.new("RGB", (500, 400), colour) for colour in (RED, BLUE)]
    gif = _encoded(frames[0], "GIF", save_all=True, append_images=frames[1:])
    assert _near(_opened(render_thumbnail(gif)), (180, 120), RED)

    for options in ({"lossless": True}, {"quality": 80}):
        clear = _halves(600, 400, (0, 0, 0, 0), (0, 0, 255, 255), mode="RGBA")
        small = _opened(render_thumbnail(_encoded(clear, "WEBP", **options)))
        assert _near(small, (60, 120), WHITE)
        assert _near(small, (300, 120), BLUE)


def test_小图地址__读取_居中裁切() -> None:
    wide = Image.new("RGB", (1600, 400), BLUE)
    wide.paste(RED, (500, 0, 1100, 400))
    small = _opened(render_thumbnail(_encoded(wide, "PNG")))
    assert all(_near(small, at, RED) for at in ((3, 3), (356, 236)))


@pytest.mark.parametrize("mode", ["1", "L", "LA", "P", "I;16", "CMYK"])
def test_小图地址__读取_各种颜色写法(mode: str) -> None:
    if mode == "I;16":
        image = Image.new(mode, (300, 200), 128 * 257)
        shade = 128
    else:
        image = Image.new("RGB", (300, 200), WHITE).convert(mode)
        shade = 255
    data = _encoded(image, "JPEG" if mode == "CMYK" else "PNG")
    assert _near(_opened(render_thumbnail(data)), (180, 120), (shade, shade, shade))


def test_小图地址__噪点图也不超过60KB() -> None:
    noise = Image.frombytes("RGB", (360, 240), random.Random(1).randbytes(360 * 240 * 3))
    _opened(render_thumbnail(_encoded(noise, "PNG")))


def test_小图地址__手机竖拍按EXIF方向摆正() -> None:
    exif = Image.Exif()
    exif[0x0112] = 6
    data = _encoded(_halves(900, 600, RED, BLUE), "JPEG", exif=exif)
    small = _opened(render_thumbnail(data))
    assert _near(small, (180, 20), RED)
    assert _near(small, (180, 220), BLUE)


@pytest.mark.parametrize("kind", ["JPEG", "PNG", "WEBP"])
def test_小图地址__小图不带拍摄地点与设备(kind: str) -> None:
    exif = Image.Exif()
    exif[ExifTags.Base.Orientation] = 6
    exif[ExifTags.Base.Make] = "SampleMaker"
    exif[ExifTags.Base.Model] = "SamplePhone 9"
    place = {ExifTags.GPS.GPSLatitudeRef: "N", ExifTags.GPS.GPSLatitude: (12.0, 34.0, 56.0)}
    exif[ExifTags.IFD.GPSInfo] = place
    data = _encoded(_halves(900, 600, RED, BLUE), kind, exif=exif)
    kept = Image.open(BytesIO(data)).getexif()
    assert kept[ExifTags.Base.Model] == "SamplePhone 9"
    assert kept.get_ifd(ExifTags.IFD.GPSInfo) == place

    small = render_thumbnail(data)

    assert not Image.open(BytesIO(small)).getexif()
    assert not [word for word in (b"Exif", b"SampleMaker", b"SamplePhone") if word in small]


@pytest.mark.parametrize(
    ("canvas", "frame"), [((10, 10), (4000, 2100)), ((2000, 2000), (3001, 2670))]
)
def test_生成小图不拖垮站点__画布超过800万像素不解码(
    canvas: tuple[int, int], frame: tuple[int, int], decodes: list[object]
) -> None:
    data = bytearray(_encoded(Image.new("P", frame), "GIF"))
    data[6:10] = canvas[0].to_bytes(2, "little") + canvas[1].to_bytes(2, "little")
    with pytest.raises(ValueError, match="pixels"):
        render_thumbnail(bytes(data))
    assert decodes == []


@pytest.mark.parametrize(
    ("ext", "width", "height", "gets"),
    [
        ("webp", 1600, 2500, True),
        ("webp", 1600, 2501, False),
        ("png", 1600, 5000, True),
        ("jpg", 1600, 5000, True),
        ("gif", 4000, 2000, True),
        ("png", 4000, 2001, False),
    ],
)
def test_小图地址__太大的图片不做小图(ext: str, width: int, height: int, gets: bool) -> None:
    assert thumbnails.gets_thumbnail(ext, width, height) is gets


@pytest.mark.parametrize("options", [{"lossless": True}, {"quality": 80}])
def test_小图地址__太大的图片不做小图_不解码(
    options: dict[str, Any], decodes: list[object]
) -> None:
    data = _encoded(Image.new("RGB", (1600, 2501)), "WEBP", **options)
    with pytest.raises(ValueError, match="pixels"):
        render_thumbnail(data)
    assert decodes == []


def test_生成小图不拖垮站点__不常见的JPEG编码不解码(decodes: list[object]) -> None:
    data = _encoded(Image.new("RGB", (30, 20)), "JPEG")
    for kind in (0xC3, 0xC9, 0xCA):
        with pytest.raises(ValueError, match="JPEG"):
            render_thumbnail(data.replace(b"\xff\xc0", bytes([0xFF, kind]), 1))
    assert decodes == []


def test_生成小图不拖垮站点__JPEG的扫描次数有上限(
    monkeypatch: pytest.MonkeyPatch, decodes: list[object]
) -> None:
    data = _encoded(_noise(60, 40), "JPEG", progressive=True)
    monkeypatch.setattr(thumbnails, "MAX_SCANS", 5)
    with pytest.raises(ValueError, match="scans"):
        render_thumbnail(data)
    assert decodes == []


@pytest.mark.parametrize("alpha", [False, True])
def test_生成小图不拖垮站点__WebP的码表组数有上限(
    monkeypatch: pytest.MonkeyPatch, decodes: list[object], alpha: bool
) -> None:
    shade = _patchwork()
    if alpha:
        image = Image.new("RGBA", (512, 512))
        image.putalpha(shade)
        data = _encoded(image, "WEBP", quality=80, method=6)
    else:
        data = _encoded(shade.convert("RGB"), "WEBP", lossless=True, method=6)
    monkeypatch.setattr(thumbnails, "MAX_CODE_GROUPS", 1)
    with pytest.raises(ValueError, match="code groups"):
        render_thumbnail(data)
    assert decodes == []


def test_生成小图不拖垮站点__WebP开头读多少有上限(
    monkeypatch: pytest.MonkeyPatch, decodes: list[object]
) -> None:
    data = _encoded(_patchwork().convert("RGB"), "WEBP", lossless=True, method=6)
    monkeypatch.setattr(webp_codes, "MAX_SYMBOLS", 1)
    with pytest.raises(ValueError, match="symbols"):
        render_thumbnail(data)
    assert decodes == []


def _webp_chunks(data: bytes) -> dict[bytes, bytes]:
    """Each chunk as it lies in the file, by its kind."""
    found, position = {}, 12
    while position < len(data):
        length = int.from_bytes(data[position + 4 : position + 8], "little")
        end = position + 8 + length + length % 2
        found[data[position : position + 4]] = data[position:end]
        position = end
    return found


def _webp(*chunks: bytes) -> bytes:
    body = b"WEBP" + b"".join(chunks)
    return b"RIFF" + len(body).to_bytes(4, "little") + body


def _clear_webp() -> dict[bytes, bytes]:
    image = Image.new("RGBA", (512, 512))
    image.putalpha(_patchwork())
    return _webp_chunks(_encoded(image, "WEBP", quality=80, method=6))


def test_生成小图不拖垮站点__WebP的透明通道最多一份(decodes: list[object]) -> None:
    parts = _clear_webp()
    data = _webp(parts[b"VP8X"], parts[b"ALPH"], parts[b"ALPH"], parts[b"VP8 "])
    with pytest.raises(ValueError, match="alpha"):
        render_thumbnail(data)
    assert decodes == []


def test_生成小图不拖垮站点__WebP开头读多少按整个文件合计(
    monkeypatch: pytest.MonkeyPatch, decodes: list[object]
) -> None:
    clear = _clear_webp()
    whole = _webp_chunks(_encoded(_patchwork().convert("RGB"), "WEBP", lossless=True, method=6))
    needed = []
    for stream in (clear[b"ALPH"][9:], whole[b"VP8L"][13:]):
        allowance = webp_codes.Allowance(lambda: None)
        webp_codes.count_code_groups(stream, 512, 512, 4096, allowance)
        needed.append(allowance.used)
    assert all(needed)
    monkeypatch.setattr(webp_codes, "MAX_SYMBOLS", sum(needed) - 1)
    with pytest.raises(ValueError, match="symbols"):
        render_thumbnail(_webp(clear[b"VP8X"], clear[b"ALPH"], whole[b"VP8L"]))
    assert decodes == []


@pytest.mark.parametrize(("red", "green", "fits"), [(15, 255, True), (16, 0, False)])
def test_生成小图不拖垮站点__WebP的码表组号有上限(red: int, green: int, fits: bool) -> None:
    fields = [(0, 1), (0, 1), (1, 1), (0, 3), (0, 1)]
    for symbol in (green, red, 0, 0, 0):
        fields += [(1, 1), (0, 1), (1, 1), (symbol, 8)]
    value = used = 0
    for number, width in fields:
        value |= number << used
        used += width
    stream = value.to_bytes(used // 8 + 1, "little")

    def count() -> int:
        allowance = webp_codes.Allowance(lambda: None)
        return webp_codes.count_code_groups(stream, 8, 8, thumbnails.MAX_CODE_GROUPS, allowance)

    if fits:
        assert count() == 4096
    else:
        with pytest.raises(ValueError, match="code groups"):
            count()


@pytest.mark.parametrize("kind", ["PNG", "GIF", "JPEG", "WEBP"])
def test_生成小图不拖垮站点__解码前的检查也算处理器时间(
    kind: str, monkeypatch: pytest.MonkeyPatch
) -> None:
    def opened(*_: object, **__: object) -> None:
        pytest.fail("went on to the decoder")

    data = _encoded(_noise(300, 200), kind)
    monkeypatch.setattr(thumbnails, "CPU_SECONDS", -1.0)
    monkeypatch.setattr(Image, "open", opened)
    with pytest.raises(TimeoutError):
        render_thumbnail(data)


def test_生成小图不拖垮站点__数WebP的码表时也看处理器时间(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    def too_late() -> None:
        raise TimeoutError

    monkeypatch.setattr(webp_codes, "CHECK_EVERY", 1)
    stream = _clear_webp()[b"ALPH"][9:]
    with pytest.raises(TimeoutError):
        webp_codes.count_code_groups(stream, 512, 512, 4096, webp_codes.Allowance(too_late))


def test_生成小图不拖垮站点__坏的图片抛异常() -> None:
    whole = {
        kind: _encoded(_noise(300, 200), kind, **options)
        for kind, options in (("PNG", {}), ("JPEG", {}), ("WEBP", {"lossless": True}), ("GIF", {}))
    }
    for data in whole.values():
        middle = len(data) // 2
        with pytest.raises(Exception):  # noqa: B017 - whatever the decoder says
            render_thumbnail(data[:middle])
    png = whole["PNG"]
    at = png.index(b"IDAT") + 200
    with pytest.raises(OSError):
        render_thumbnail(png[:at] + bytes(50) + png[at + 50 :])
    with pytest.raises(Exception):  # noqa: B017
        render_thumbnail(b"not a picture")


_LARGE: dict[str, tuple[str, dict[str, Any], tuple[int, int], int]] = {
    "PNG": ("PNG", {"compress_level": 1}, (1600, 5000), 8),
    "GIF": ("GIF", {}, (3464, 2309), 6),
    "JPEG": ("JPEG", {"quality": 50, "progressive": True, "subsampling": 0}, (1600, 5000), 256),
    "WebP有损": ("WEBP", {"quality": 70, "method": 0}, (1600, 2500), 256),
    "WebP无损": ("WEBP", {"lossless": True, "quality": 0, "method": 0}, (1600, 2500), 8),
}


@pytest.mark.parametrize("name", _LARGE)
def test_生成小图不拖垮站点__超过处理器时间就停(name: str, monkeypatch: pytest.MonkeyPatch) -> None:
    kind, options, size, colours = _LARGE[name]
    data = _encoded(_noise(*size, colours), kind, **options)

    started = time.thread_time()
    _opened(render_thumbnail(data))
    assert time.thread_time() - started < thumbnails.CPU_SECONDS

    monkeypatch.setattr(thumbnails, "CPU_SECONDS", 0.001)
    with pytest.raises(TimeoutError):
        render_thumbnail(data)


class _Source:
    """Hands out one made-up original, and counts."""

    def __init__(self) -> None:
        self.loads = 0
        self.held = 0

    async def __call__(self) -> Reading:
        self.loads += 1
        self.held += 1
        return Reading(b"original", "image/png", self._release)

    def _release(self) -> None:
        self.held -= 1


class _Renderer:
    """Stands in for the decoder: waits for `go`, and keeps count."""

    def __init__(self) -> None:
        self.calls = 0
        self.running = 0
        self.most = 0
        self.result: bytes | Exception = b"small"
        self.go = threading.Event()
        self.go.set()
        self._lock = threading.Lock()

    def __call__(self, data: bytes) -> bytes:
        with self._lock:
            self.calls += 1
            self.running += 1
            self.most = max(self.most, self.running)
        assert self.go.wait(10)
        time.sleep(0.005)
        with self._lock:
            self.running -= 1
        if isinstance(self.result, Exception):
            raise self.result
        return self.result


@pytest.fixture
def renderer(monkeypatch: pytest.MonkeyPatch) -> _Renderer:
    stand_in = _Renderer()
    monkeypatch.setattr(thumbnails, "render_thumbnail", stand_in)
    return stand_in


async def _until(condition: Callable[[], bool]) -> None:
    for _ in range(10_000):
        if condition():
            return
        await asyncio.sleep(0.001)
    pytest.fail("waited too long")


async def test_生成小图不拖垮站点__同时只生成一张且不重复生成(renderer: _Renderer) -> None:
    made, source = Thumbnails(), _Source()
    keys = [uuid.uuid4() for _ in range(10)]

    assert await asyncio.gather(*(made.make(key, source) for key in keys)) == [b"small"] * 10
    assert renderer.most == 1
    assert await asyncio.gather(*(made.make(key, source) for key in keys)) == [b"small"] * 10
    assert renderer.calls == source.loads == 10
    assert [made.cached(key) for key in keys] == [b"small"] * 10

    again = uuid.uuid4()
    assert made.cached(again) is None
    await asyncio.gather(made.make(again, source), made.make(again, source))
    assert renderer.calls == 11
    assert source.held == 0


async def test_生成小图不拖垮站点__原图没有了就没有小图(renderer: _Renderer) -> None:
    async def nothing() -> None:
        return None

    made, key = Thumbnails(), uuid.uuid4()
    assert await made.make(key, nothing) is None
    assert renderer.calls == 0
    assert await made.make(key, _Source()) == b"small"


async def test_生成小图不拖垮站点__排队超时503(renderer: _Renderer) -> None:
    made, source = Thumbnails(wait_seconds=0.05), _Source()
    renderer.go.clear()
    first = asyncio.ensure_future(made.make(uuid.uuid4(), source))
    await _until(lambda: renderer.running == 1)

    with pytest.raises(StorageUnavailable) as refused:
        await made.make(uuid.uuid4(), source)

    assert refused.value.headers == {"Cache-Control": "no-store"}
    assert source.loads == 1
    renderer.go.set()
    assert await first == b"small"


async def test_生成小图不拖垮站点__请求被取消时不放行第二张(renderer: _Renderer) -> None:
    made, source = Thumbnails(), _Source()
    renderer.go.clear()
    key = uuid.uuid4()
    first = asyncio.ensure_future(made.make(key, source))
    await _until(lambda: renderer.running == 1)
    first.cancel()
    await asyncio.gather(first, return_exceptions=True)
    assert first.cancelled()

    second = asyncio.ensure_future(made.make(uuid.uuid4(), source))
    await asyncio.sleep(0.05)
    assert (renderer.calls, source.loads) == (1, 1)
    # the original is still being read by the thread
    assert source.held == 1

    renderer.go.set()
    assert await second == b"small"
    assert made.cached(key) == b"small"
    assert renderer.most == 1
    assert source.held == 0


async def test_生成小图不拖垮站点__缓存满了丢最久没用的(renderer: _Renderer) -> None:
    made, source = Thumbnails(max_bytes=10), _Source()  # room for two of five bytes
    first, second, third = (uuid.uuid4() for _ in range(3))
    await made.make(first, source)
    await made.make(second, source)
    assert made.cached(first)

    await made.make(third, source)

    assert made.cached(second) is None
    assert made.cached(first) == made.cached(third) == b"small"


async def test_生成小图不拖垮站点__解不开的不再解第二次(
    renderer: _Renderer, monkeypatch: pytest.MonkeyPatch
) -> None:
    made, source = Thumbnails(), _Source()
    key = uuid.uuid4()
    renderer.result = OSError("broken")
    for _ in range(2):
        with pytest.raises(ThumbnailFailed):
            await made.make(key, source)
    assert (renderer.calls, source.loads, source.held) == (1, 1, 0)

    # only so many are remembered, and the earliest goes first
    monkeypatch.setattr(thumbnails, "MAX_FAILED", 2)
    for other in (uuid.uuid4(), uuid.uuid4()):
        with pytest.raises(ThumbnailFailed):
            await made.make(other, source)
    with pytest.raises(ThumbnailFailed):
        await made.make(key, source)
    assert renderer.calls == 4


async def test_生成小图不拖垮站点__内存不够不算解不开(renderer: _Renderer) -> None:
    made, source, key = Thumbnails(), _Source(), uuid.uuid4()
    renderer.result = MemoryError()
    with pytest.raises(StorageUnavailable) as refused:
        await made.make(key, source)
    assert refused.value.headers == {"Cache-Control": "no-store"}
    assert source.held == 0

    renderer.result = b"small"
    assert await made.make(key, source) == b"small"


async def test_生成小图不拖垮站点__解不开的不排队(renderer: _Renderer) -> None:
    made, source = Thumbnails(wait_seconds=0.05), _Source()
    broken = uuid.uuid4()
    renderer.result = OSError("broken")
    with pytest.raises(ThumbnailFailed):
        await made.make(broken, source)
    renderer.result = b"small"
    renderer.go.clear()
    running = asyncio.ensure_future(made.make(uuid.uuid4(), source))
    await _until(lambda: renderer.running == 1)

    with pytest.raises(ThumbnailFailed):
        await made.make(broken, source)

    renderer.go.set()
    await running


async def test_生成小图不拖垮站点__存储出错不记(renderer: _Renderer) -> None:
    source, tries = _Source(), count()

    async def load() -> Reading | None:
        if next(tries) == 0:
            raise StorageUnavailable
        return await source()

    made, key = Thumbnails(), uuid.uuid4()
    loader: Callable[[], Awaitable[Reading | None]] = load
    with pytest.raises(StorageUnavailable):
        await made.make(key, loader)
    assert await made.make(key, loader) == b"small"


async def test_小图地址__排队跨过零点不清掉当天的流量() -> None:
    noon = datetime(2030, 1, 1, 12, tzinfo=UTC)
    midnight = day_start(noon) + timedelta(days=1)
    now = [midnight - timedelta(seconds=1)]
    traffic = DailyByteCounter(100_000)

    class Queue:
        def cached(self, key: uuid.UUID) -> None:
            return None

        async def make(self, key: uuid.UUID, load: object) -> bytes:
            # meanwhile the next day begins, and others use all of it
            now[0] = midnight + timedelta(seconds=1)
            assert traffic.allow(traffic.limit, now[0])
            return b"small"

    class Session:
        async def close(self) -> None:
            pass

    service = MediaService(
        cast(AsyncSession, Session()),
        cast(ObjectStorage, None),
        lambda: now[0],
        cast(ByteBudget, None),
        owner_id=None,
    )
    media = Media(id=uuid.uuid4(), ext="png", width=20, height=10)

    with pytest.raises(TooManyRequestsError):
        await service.read_thumbnail(media, traffic, cast(Thumbnails, Queue()))

    assert not traffic.fits(1, now[0])


_LOADED_BY_RENDERING = """
import sys
from pathlib import Path
from app.content.media.thumbnails import render_thumbnail
for name in sys.argv[1:]:
    render_thumbnail(Path(name).read_bytes())
print(*(name for name in sys.modules if name.startswith("PIL.")))
"""


@pytest.fixture(scope="module")
def loaded_by_rendering(tmp_path_factory: pytest.TempPathFactory) -> set[str]:
    """The parts of Pillow in memory after one small picture of each kind, in a process of its
    own. The samples are made here: saving them loads more than reading them."""
    folder = tmp_path_factory.mktemp("samples")
    turned = Image.Exif()
    turned[ExifTags.Base.Orientation] = 6
    samples: list[tuple[str, str, dict[str, object]]] = [
        ("RGB", "JPEG", {}),
        ("RGB", "JPEG", {"exif": turned}),
        ("RGBA", "PNG", {}),
        ("I;16", "PNG", {}),
        ("RGBA", "WEBP", {}),
        ("P", "GIF", {}),
    ]
    names = []
    for number, (mode, kind, options) in enumerate(samples):
        names.append(str(folder / str(number)))
        Image.new(mode, (900, 600)).save(names[-1], kind, **options)
    result = subprocess.run(
        [sys.executable, "-c", _LOADED_BY_RENDERING, *names],
        capture_output=True,
        text=True,
        check=True,
    )
    return set(result.stdout.split())


def test_生成小图不拖垮站点__缩图不加载图片运算模块(loaded_by_rendering: set[str]) -> None:
    # CVE-2026-137940 is in ImageMath, which nothing here needs
    assert "PIL.Image" in loaded_by_rendering
    assert not loaded_by_rendering & {"PIL.ImageMath", "PIL._imagingmath"}


def test_生成小图不拖垮站点__缩图只加载用得到的格式(loaded_by_rendering: set[str]) -> None:
    formats = {name for name in loaded_by_rendering if name.endswith("ImagePlugin")}
    assert formats == {
        "PIL.GifImagePlugin",
        "PIL.JpegImagePlugin",
        "PIL.PngImagePlugin",
        "PIL.WebPImagePlugin",
        # these two Pillow always loads before it opens or saves anything
        "PIL.BmpImagePlugin",
        "PIL.PpmImagePlugin",
    }

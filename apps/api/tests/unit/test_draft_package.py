"""The package a draft arrives in: a zip from outside, taken whole or not at all."""

from __future__ import annotations

import contextlib
import hashlib
import io
import json
import random
import struct
import threading
import tracemalloc
import uuid
import warnings
import zipfile
from collections.abc import Mapping
from concurrent.futures import ThreadPoolExecutor
from typing import Any

import pytest

from app.content.inbox import package as package_module
from app.content.inbox.package import (
    MAX_BODY_BYTES,
    MAX_IMAGES,
    MAX_MANIFEST_BYTES,
    MAX_PACKAGE_BYTES,
    MAX_UNPACKED_BYTES,
    PackageRejected,
    media_id,
    post_id,
    read_package,
    render_body,
    unlisted_placeholders,
)
from app.content.media.service import local_media_addresses
from app.core import images
from app.core.images import clean_image
from tests import image_samples

PICTURE = image_samples.png(16, 8)
BODY = "开头\n\n![示意图]({{home}})\n"


def manifest(**changes: Any) -> dict[str, Any]:
    base = {
        "version": 1,
        "slug": "hello",
        "title": "你好",
        "summary": "一句话",
        "images": {"home": "home-zh.png"},
    }
    return base | changes


def pack(
    manifest: Any = None,
    body: str | bytes = BODY,
    files: Mapping[str, bytes] | None = None,
    *,
    compression: int = zipfile.ZIP_DEFLATED,
    year: int = 2026,
    manifest_prefix: bytes = b"",
    extra_entries: tuple[tuple[str, bytes], ...] = (),
) -> bytes:
    """A zip; pass `manifest` as bytes to write it as it is."""
    if manifest is None:
        manifest = globals()["manifest"]()
    if not isinstance(manifest, bytes):
        manifest = json.dumps(manifest).encode()
    body = body.encode() if isinstance(body, str) else body
    if files is None:
        files = {"home-zh.png": PICTURE}
    entries = [("manifest.json", manifest_prefix + manifest), ("body.md", body)]
    entries += [*files.items(), *extra_entries]
    out = io.BytesIO()
    with zipfile.ZipFile(out, "w") as archive, warnings.catch_warnings():
        warnings.simplefilter("ignore")  # a repeated name is what some cases are about
        for name, data in entries:
            info = zipfile.ZipInfo(name, date_time=(year, 1, 1, 0, 0, 0))
            info.compress_type = compression
            archive.writestr(info, data)
    return out.getvalue()


def many_images(count: int) -> bytes:
    names = {f"p{i}": f"{i}.png" for i in range(count)}
    body = "".join(f"![图]({{{{{name}}}}})\n" for name in names)
    return pack(manifest(images=names), body, {file: PICTURE for file in names.values()})


def patched(data: bytes, *, central: int, local: int | None, value: bytes) -> bytes:
    """Overwrite a header field of the last entry, at these offsets into its two headers."""
    out = bytearray(data)
    at = out.rfind(b"PK\x01\x02")
    out[at + central : at + central + len(value)] = value
    if local is not None:
        header = int.from_bytes(out[at + 42 : at + 46], "little")
        out[header + local : header + local + len(value)] = value
    return bytes(out)


def rejected(data: bytes) -> list[dict[str, str]]:
    with pytest.raises(PackageRejected) as caught:
        read_package(data)
    errors = caught.value.errors
    assert errors
    for error in errors:
        assert set(error) == {"field", "code", "message"}
        assert all(error.values())
        "".join(error.values()).encode()  # fit to be written into a result
    return errors


def fields(data: bytes) -> list[str]:
    return [error["field"] for error in rejected(data)]


def test_投递包必须完整且合格_合格包() -> None:
    p = read_package(pack())
    assert (p.slug, p.images[0].placeholder, p.images[0].file) == ("hello", "home", "home-zh.png")
    assert (p.title, p.summary, p.body, p.replace) == ("你好", "一句话", BODY, False)
    assert p.images[0].data == PICTURE


def test_投递包必须完整且合格_短字段去掉首尾空白_可要求替换_图片可以没有() -> None:
    given = manifest(slug=" hello\n", title=" 你好 ", summary="\t一句话 ", images={}, replace=True)
    p = read_package(pack(given, "正文", {}, compression=zipfile.ZIP_STORED))
    assert (p.slug, p.title, p.summary, p.images, p.replace) == (
        "hello",
        "你好",
        "一句话",
        (),
        True,
    )


def test_投递包必须完整且合格_二十张图通过() -> None:
    assert len(read_package(many_images(MAX_IMAGES)).images) == 20


missing = {key: value for key, value in manifest().items() if key != "title"}


@pytest.mark.parametrize(
    ("data", "field"),
    [
        pytest.param(pack(files={}), "images/home-zh.png", id="缺文件"),
        pytest.param(
            pack(files={"home-zh.png": PICTURE, "extra.png": PICTURE}), "extra.png", id="多一个文件"
        ),
        pytest.param(pack(manifest(replace="true")), "manifest", id="replace是字符串"),
        pytest.param(pack(body="没有图"), "images", id="列了但正文没用的占位名"),
        pytest.param(pack(manifest(draft=True)), "manifest", id="清单多一个字段"),
        pytest.param(pack(missing), "manifest", id="清单缺字段"),
        pytest.param(pack(manifest(version=2)), "manifest", id="版本不认识"),
        pytest.param(pack(manifest(version=True)), "manifest", id="版本是布尔"),
        pytest.param(pack(manifest(title="字" * 121)), "title", id="标题121字"),
        pytest.param(pack(manifest(summary=" ")), "summary", id="摘要为空"),
        pytest.param(pack(manifest(slug="a/b")), "slug", id="地址不合格"),
        pytest.param(pack(manifest(title="a\ud800")), "title", id="标题含代理字符"),
        pytest.param(pack(manifest(summary="a\x00b")), "summary", id="摘要含NUL"),
        pytest.param(pack(body="a\x00{{home}}"), "body", id="正文含NUL"),
        pytest.param(pack(body=" \n", files={}, manifest=manifest(images={})), "body", id="空正文"),
        pytest.param(pack(body="{{home}}" + "字" * 100_000), "body", id="正文超长"),
        # short as written, too long once the placeholders are addresses
        pytest.param(pack(body="{{home}}" * 2000), "body", id="换成地址后超长"),
        pytest.param(pack(body=b"x" * (MAX_BODY_BYTES + 1)), "body", id="正文超过512KB"),
        pytest.param(pack(body=b"\xff{{home}}"), "body", id="正文非UTF8"),
        pytest.param(many_images(21), "images", id="图21张"),
        pytest.param(pack(files={"a/home-zh.png": PICTURE}), "package", id="文件名带目录"),
        pytest.param(pack(files={"../x.png": PICTURE}), "package", id="文件名向上"),
        pytest.param(pack(files={".hidden": b""}), "package", id="点开头"),
        pytest.param(pack(files={"图.png": PICTURE}), "package", id="非ASCII文件名"),
        pytest.param(pack(files={"a" * 101: b""}), "package", id="文件名过长"),
        pytest.param(pack(files={"sub/": b""}), "package", id="目录条目"),
        pytest.param(pack(extra_entries=(("home-zh.png", PICTURE),)), "package", id="重名条目"),
        pytest.param(b"not a zip", "package", id="不是zip"),
        pytest.param(b"", "package", id="空对象"),
        pytest.param(pack()[:-30], "package", id="截断"),
        # a sound zip, so that nothing but its size is wrong with it as a package
        pytest.param(
            pack(
                files={"home-zh.png": PICTURE, "x.bin": bytes(MAX_PACKAGE_BYTES)},
                compression=zipfile.ZIP_STORED,
            ),
            "package",
            id="超过20MB",
        ),
        pytest.param(
            pack(files={f"{i}.png": bytes(MAX_UNPACKED_BYTES // 4 + 1) for i in range(4)}),
            "package",
            id="解开超过30MB",
        ),
        pytest.param(pack(files={f"{i}": b"" for i in range(200)}), "package", id="条目太多"),
        pytest.param(pack(compression=zipfile.ZIP_BZIP2), "package", id="bzip2"),
        pytest.param(pack(compression=zipfile.ZIP_LZMA), "package", id="lzma"),
        pytest.param(patched(pack(), central=8, local=6, value=b"\x01\x00"), "package", id="加密"),
        pytest.param(
            patched(pack(), central=6, local=4, value=b"\xff\x00"), "package", id="版本过高"
        ),
        pytest.param(
            patched(pack(), central=24, local=22, value=struct.pack("<I", 10)),
            "package",
            id="声明大小偏小",
        ),
        pytest.param(
            patched(pack(), central=16, local=14, value=bytes(4)), "package", id="校验和不符"
        ),
        pytest.param(pack(manifest(title=1)), "manifest", id="标题是数字"),
        pytest.param(pack(manifest(images=["home-zh.png"])), "manifest", id="images是数组"),
        pytest.param(pack(manifest(images={"home": 1})), "manifest", id="文件名是数字"),
        pytest.param(pack(manifest=b"[]"), "manifest", id="清单是数组"),
        pytest.param(pack(manifest=b"{"), "manifest", id="清单不是JSON"),
        pytest.param(pack(manifest=b"\xff"), "manifest", id="清单非UTF8"),
        pytest.param(pack(manifest=b"[" * 8000 + b"]" * 8000), "manifest", id="清单嵌套很深"),
        pytest.param(pack(manifest=b"[" * 16000), "manifest", id="清单嵌套不闭合"),
        pytest.param(pack(manifest=b"1" * 10_000), "manifest", id="清单超长数字"),
        pytest.param(
            pack(manifest=b" " * MAX_MANIFEST_BYTES + b"{}"), "manifest", id="清单超过16KB"
        ),
        pytest.param(pack(manifest(images={"Home": "home-zh.png"})), "images", id="占位名不合规"),
        pytest.param(pack(manifest(images={"home": "../a.png"})), "images", id="清单文件名不合规"),
        pytest.param(pack(manifest(images={"home": "body.md"})), "images", id="图片指向正文"),
        pytest.param(
            pack(
                manifest(images={"home": "home-zh.png", "b": "home-zh.png"}),
                "{{home}} {{b}}",
            ),
            "images",
            id="两个占位名一个文件",
        ),
    ],
)
def test_投递包必须完整且合格_拒绝(data: bytes, field: str) -> None:
    assert field in fields(data)


@pytest.mark.parametrize(
    ("data", "field", "code"),
    [
        # each of these would still be refused on the same field, for another reason
        pytest.param(
            patched(pack(), central=8, local=6, value=b"\x01\x00"),
            "package",
            "encrypted",
            id="加密",
        ),
        pytest.param(
            pack(manifest=b" " * MAX_MANIFEST_BYTES + json.dumps(manifest()).encode()),
            "manifest",
            "too_large",
            id="清单超过16KB",
        ),
        pytest.param(
            pack(body=b"{{home}}" + b"x" * MAX_BODY_BYTES), "body", "too_large", id="正文超过512KB"
        ),
    ],
)
def test_投递包必须完整且合格_拒绝原因(data: bytes, field: str, code: str) -> None:
    assert [(error["field"], error["code"]) for error in rejected(data)] == [(field, code)]


def test_投递包必须完整且合格_小线程栈里的深层清单() -> None:
    """A thread with a small stack gives up on nesting that the main thread would read."""
    data = pack(manifest=b"[" * 8000 + b"]" * 8000)
    before = threading.stack_size(256 * 1024)
    try:
        with ThreadPoolExecutor(max_workers=1) as pool:
            refused = pool.submit(read_package, data).exception()
    finally:
        threading.stack_size(before)
    assert isinstance(refused, PackageRejected)


def test_投递包必须完整且合格_条目太多时不解析zip(monkeypatch: pytest.MonkeyPatch) -> None:
    """Opening a zip builds an object for every entry, so the count has to come first."""
    data = pack(files={f"{i}": b"" for i in range(200)})

    def opened(*args: object, **kwargs: object) -> None:
        raise AssertionError("the zip was opened")

    monkeypatch.setattr(zipfile, "ZipFile", opened)
    assert [error["code"] for error in rejected(data)] == ["too_many"]


def test_投递包必须完整且合格_压缩炸弹只解到上限() -> None:
    out = io.BytesIO()
    with (
        zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as archive,
        archive.open("bomb", "w") as entry,
    ):
        for _ in range(200):
            entry.write(bytes(1024**2))
    data = out.getvalue()
    tracemalloc.start()
    try:
        [error] = rejected(data)
        _, peak = tracemalloc.get_traced_memory()
    finally:
        tracemalloc.stop()
    assert error["code"] == "too_large"
    assert peak < 3 * MAX_UNPACKED_BYTES


@pytest.mark.parametrize("name", ["manifest.json", "body.md"])
def test_投递包必须完整且合格_没有清单或正文(name: str) -> None:
    out = io.BytesIO()
    with zipfile.ZipFile(io.BytesIO(pack())) as source, zipfile.ZipFile(out, "w") as archive:
        for info in source.infolist():
            if info.filename != name:
                archive.writestr(info, source.read(info))
    assert name.split(".")[0] in fields(out.getvalue())


def test_投递包必须完整且合格_损坏的压缩流() -> None:
    data = bytearray(pack(body="{{home}}" + "abc" * 1000))
    start = data.find(b"body.md") + len(b"body.md")
    data[start : start + 4] = b"\xff\xff\xff\xff"  # not a deflate block type
    assert fields(bytes(data)) == ["package"]


def test_投递包必须完整且合格_任意损坏只会拒绝() -> None:
    rng = random.Random(20261230)
    good = pack()
    for _ in range(2000):
        data = bytearray(good)
        for _ in range(rng.randint(1, 8)):
            data[rng.randrange(len(data))] = rng.randrange(256)
        with contextlib.suppress(PackageRejected):
            read_package(bytes(data))


def test_投递包必须完整且合格_逐条指出() -> None:
    data = pack(manifest(title="", summary=""), files={"other.png": PICTURE})
    assert set(fields(data)) == {"title", "summary", "images/home-zh.png", "other.png"}


def test_图片按现有规则处理_超宽逐张列出尺寸() -> None:
    wide = image_samples.png(1601, 10)
    data = pack(
        manifest(images={"a": "a.png", "b": "b.png"}),
        "{{a}} {{b}}",
        {"a.png": wide, "b.png": wide},
    )
    errors = rejected(data)
    assert [error["field"] for error in errors] == ["images/a.png", "images/b.png"]
    for error in errors:
        assert error["code"] == "too_large_dimensions"
        assert "1601×10" in error["message"]


@pytest.mark.parametrize(
    "picture",
    [
        image_samples.jpeg_oriented(6),
        image_samples.png_oriented(3),
        image_samples.webp_oriented(8),
    ],
    ids=["jpeg", "png", "webp"],
)
def test_图片按现有规则处理_方向标记拒绝(picture: bytes) -> None:
    [error] = rejected(pack(files={"home-zh.png": picture}))
    assert (error["field"], error["code"]) == ("images/home-zh.png", "rotated")
    assert "转正" in error["message"]


def test_图片按现有规则处理_超过5MB写出大小() -> None:
    big = image_samples.jpeg(16, 8, trailing=bytes(6 * 1024 * 1024))
    [error] = rejected(pack(files={"home-zh.png": big}))
    assert (error["field"], error["code"]) == ("images/home-zh.png", "too_large")
    assert "6.1 MB" in error["message"]


@pytest.mark.parametrize(
    ("picture", "code"),
    [
        (b"<svg/>", "unsupported_type"),
        (PICTURE[:20], "corrupt"),
        (image_samples.png(16, 8, animated=True), "animated"),
        (image_samples.gif(5000, 10), "too_large_dimensions"),
    ],
    ids=["类型", "损坏", "动图", "超大GIF"],
)
def test_图片按现有规则处理_类型与完整性(picture: bytes, code: str) -> None:
    [error] = rejected(pack(files={"home-zh.png": picture}))
    assert (error["field"], error["code"]) == ("images/home-zh.png", code)


def test_投递包必须完整且合格_清单带BOM() -> None:
    assert read_package(pack(manifest_prefix=b"\xef\xbb\xbf")).slug == "hello"


def test_重复投递_编号只由内容与序号决定() -> None:
    first = read_package(pack())
    again = read_package(pack(manifest(replace=True), year=2027, compression=zipfile.ZIP_STORED))
    changed = read_package(pack(body=BODY + "改"))
    other_picture = read_package(pack(files={"home-zh.png": image_samples.png(16, 9)}))

    assert post_id(first) == post_id(again)
    assert post_id(first).version == 5
    assert len({post_id(p) for p in (first, changed, other_picture)}) == 3
    assert post_id(first) != post_id(first, 1)

    assert media_id(PICTURE) == media_id(bytes(PICTURE))
    assert media_id(PICTURE).version == 5
    assert media_id(PICTURE) != media_id(PICTURE, 1)
    assert media_id(PICTURE) != media_id(image_samples.png(16, 9))


def test_重复投递_编号的算法固定() -> None:
    """A later release must arrive at the same ids, or the same package is stored twice."""
    p = read_package(pack())
    namespace = uuid.uuid5(uuid.NAMESPACE_URL, "https://blog.curryxu.com/agent-drafts")
    digest = hashlib.sha256(PICTURE).hexdigest()
    canonical = (
        '{"body":' + json.dumps(BODY) + ',"images":{"home":"' + digest + '"},"n":0,'
        '"slug":"hello","summary":"\\u4e00\\u53e5\\u8bdd",'
        '"title":"\\u4f60\\u597d","version":1}'
    )
    assert post_id(p) == uuid.uuid5(namespace, canonical)
    assert media_id(PICTURE, 2) == uuid.uuid5(namespace, f"{digest}:2")


def test_投递包必须完整且合格_没列出的占位名保留() -> None:
    body = "{{home}} {{name}} {{name}} {{Not A Name}}"
    p = read_package(pack(body=body))
    assert unlisted_placeholders(p) == ["name"]
    rendered = render_body(p.body, {"home": "/media/x.png"})
    assert rendered == "/media/x.png {{name}} {{name}} {{Not A Name}}"


@pytest.mark.parametrize("extension", [".png", ".1", "foo", "9"])
def test_投递包必须完整且合格_占位名后面跟扩展名(extension: str) -> None:
    [error] = rejected(pack(body=f"![示意图]({{{{home}}}}{extension})\n"))

    assert (error["field"], error["code"]) == ("body", "invalid_format")
    assert error["message"] == "{{home}} 后面不能直接接扩展名、字母或数字"


@pytest.mark.parametrize(
    "body",
    [
        BODY + "见 {{home}}.\n",
        BODY + "{{home}}.然后\n",
        BODY + "{{home}}然后\n",
        BODY + "{{home}}_ {{home}}- {{home}} a\n",
        BODY + "{{other}}.png {{other}}foo\n",
    ],
    ids=["句末", "句点后接中文", "后接中文", "下划线连字符空格", "没列出的占位名"],
)
def test_投递包必须完整且合格_占位名后面的句点与没列出的名字照常接受(body: str) -> None:
    assert read_package(pack(body=body)).body == body


@pytest.mark.parametrize(
    ("files", "code", "shown"),
    [
        ({"首页 截图.png": PICTURE}, "invalid_name", "'首页 截图.png'"),
        ({"a" * 101: b""}, "invalid_name", "'" + "a" * 60 + "'…"),
        ({"a\nb.png": b""}, "invalid_name", "'a\\nb.png'"),
    ],
    ids=["中文", "过长截断", "换行"],
)
def test_投递包必须完整且合格_不合规的文件名写出来(
    files: dict[str, bytes], code: str, shown: str
) -> None:
    [error] = rejected(pack(files=files))

    assert (error["field"], error["code"]) == ("package", code)
    assert error["message"] == (
        f"文件名 {shown} 不能用：包里只能平铺放文件，文件名以字母或数字开头，"
        "只用英文字母、数字、点、下划线和连字符，最多 100 个字符"
    )


def test_投递包必须完整且合格_重名的文件写出来() -> None:
    [error] = rejected(pack(extra_entries=(("home-zh.png", PICTURE),)))

    assert (error["code"], error["message"]) == ("duplicate_name", "包里有重名的文件 'home-zh.png'")


_PICTURE_ADDRESS = "/media/" + "a" * 32 + "-16x8.png"


@pytest.mark.parametrize("before", ["x", "Z", "9", ".", "_", "-"])
def test_投递包必须完整且合格_占位名前面紧挨着字(before: str) -> None:
    body = before + "{{home}}\n"

    [error] = rejected(pack(body=body))

    assert (error["field"], error["code"]) == ("body", "invalid_format")
    reason = "前面不能直接接英文字母、数字、点、下划线、连字符或另一张图片"
    assert error["message"] == "{{home}} " + reason
    # the publishing rules would not know this as a picture's address
    assert not local_media_addresses(render_body(body, {"home": _PICTURE_ADDRESS}))


def test_投递包必须完整且合格_两个占位名紧挨着() -> None:
    [error] = rejected(pack(body="{{home}}{{home}}\n"))

    assert (error["field"], error["code"]) == ("body", "invalid_format")


@pytest.mark.parametrize(
    "before",
    ["", "\n", " ", "(", "![图](", '<img src="', "<img src='", "[", "<", "图", "：", "{{other}}"],
)
def test_投递包必须完整且合格_占位名前面的正常写法(before: str) -> None:
    body = before + "{{home}}\n"

    assert read_package(pack(body=body)).body == body
    assert local_media_addresses(render_body(body, {"home": _PICTURE_ADDRESS}))


@pytest.mark.parametrize(
    "body",
    [
        "![图]({{home}}图)",
        "![图]({{home}}_)",
        "![图]({{home}}-)",
        "![图]({{home}}/)",
        "![图]({{home}}?x=1)",
        "![图](/{{home}})",
        "![图]( <{{home}}#a> )",
        '![图]({{home}}图 "标题")',
        '<img src="{{home}}图" alt="图">',
        "<img alt='图' src='/{{home}}'>",
        "<img src={{home}}/>",
    ],
)
def test_投递包必须完整且合格_图片地址里多了别的字(body: str) -> None:
    [error] = rejected(pack(body=body + "\n"))

    assert (error["field"], error["code"]) == ("body", "invalid_format")
    assert error["message"] == "{{home}} 放在图片或链接的地址里时，地址只能是它本身"


@pytest.mark.parametrize(
    "body",
    [
        "![图]({{home}})",
        "![图]( {{home}} )",
        "![图](<{{home}}>)",
        '![图]({{home}} "标题")',
        "![图]({{home}} '标题')",
        "![图]({{home}}\n)",
        "![图]({{home}} (标题))",
        '<img src="{{home}}" alt="图" width="200">',
        "<img src=' {{home}} '>",
        "<img src={{home}}>",
        '<img data-src=x src = "{{home}}">',
        "[![图]({{home}})](https://example.test/)",
        "看这张{{home}}图",
        "![图]({{home}})（{{home}}图）",
        "![{{home}}图](https://example.test/a.png) {{home}}",
    ],
)
def test_投递包必须完整且合格_图片地址的正常写法(body: str) -> None:
    assert read_package(pack(body=body + "\n")).body == body + "\n"


# All the pictures of a package together may be walked in only so many steps.

_TOO_COMPLEX = "图片加起来太复杂，超过整包的上限；请减少图片，或者拆成两篇"


def _busy(frames: int) -> bytes:
    """A GIF within the limit on one picture: a step for each frame, and one for its data."""
    plain = image_samples.gif(1, 1)
    frame = b"\x2c" + bytes(4) + b"\x01\x00\x01\x00\x00\x02\x00"
    return plain[:19] + frame * frames + plain[19:]


def _with_pictures(pictures: list[bytes]) -> bytes:
    names = {f"p{i}": f"{i}.gif" for i in range(len(pictures))}
    body = "".join(f"![图]({{{{{name}}}}})\n" for name in names)
    files = dict(zip(names.values(), pictures, strict=True))
    return pack(manifest(images=names), body, files)


def test_投递包必须完整且合格_图片加起来步数超过整包上限() -> None:
    # 38 000 steps each, so five are within the limit and six are past it
    assert read_package(_with_pictures([_busy(19_000)] * 5)).images

    [error] = rejected(_with_pictures([_busy(19_000)] * 6))

    assert (error["field"], error["code"], error["message"]) == (
        "images",
        "too_complex",
        _TOO_COMPLEX,
    )


def test_投递包必须完整且合格_超过整包上限后不再看后面的图(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    seen: list[int] = []
    real = images.exif_orientation

    def looked_at(data: bytes, *args: Any) -> int:
        seen.append(len(data))
        return real(data, *args)

    monkeypatch.setattr(package_module, "exif_orientation", looked_at)
    # the last is no picture at all, which would be told if it were looked at
    errors = rejected(_with_pictures([_busy(19_000)] * 8 + [b"not a picture"]))

    assert [error["code"] for error in errors] == ["too_complex"]
    assert len(seen) <= 6


def test_投递包必须完整且合格_被单张上限拒掉的图也计入整包() -> None:
    errors = rejected(_with_pictures([_busy(60_000)] * 8))

    assert errors[-1]["code"] == "too_complex"
    assert [error["code"] for error in errors].count("corrupt") < 8


def test_投递包必须完整且合格_步数多的正常包照收() -> None:
    """Five terminal recordings of 6000 frames each."""
    recording = image_samples.gif(3, 2, frames=6000)

    assert len(read_package(_with_pictures([recording] * 5)).images) == 5


def test_投递包记下清理后的大小() -> None:
    picture = image_samples.png(16, 8, text=True)

    [image] = read_package(pack(files={"home-zh.png": picture})).images

    assert image.clean_size == len(clean_image(picture).data) < len(picture)


@pytest.mark.parametrize(
    ("file", "picture"),
    [
        # 50 000 and 20 000 steps: past what one picture may take, far within the package's
        ("big.gif", _busy(25_000)),
        ("big.jpg", image_samples.jpeg(16, 8)[:2] + b"\xff\xdb\x00\x02" * 20_000
         + image_samples.jpeg(16, 8)[2:]),
    ],
    ids=["gif", "jpeg"],
)  # fmt: skip
def test_投递包必须完整且合格_整包上限之内单张上限照旧(file: str, picture: bytes) -> None:
    [error] = rejected(pack(files={file: picture}, manifest=manifest(images={"home": file})))

    assert (error["field"], error["code"]) == (f"images/{file}", "corrupt")


# computed from `pack()` before packages knew a language: stored drafts are recognised by it
_ID_WITHOUT_LANGUAGE = uuid.UUID("e016fa89-1069-530c-9ade-b4661a7edc00")


def test_稿件包可以带文章语言_旧写法编号不变() -> None:
    p = read_package(pack())
    assert p.language == "zh"
    assert post_id(p) == _ID_WITHOUT_LANGUAGE
    assert post_id(read_package(pack(manifest(language="zh")))) == _ID_WITHOUT_LANGUAGE


def test_稿件包可以带文章语言_带英文是另一篇() -> None:
    p = read_package(pack(manifest(language="en")))
    assert p.language == "en"
    assert post_id(p) != _ID_WITHOUT_LANGUAGE


@pytest.mark.parametrize("language", ["fr", "EN", "", 1, True, None, ["en"], {"en": 1}])
def test_投递包必须完整且合格_语言值不认识(language: Any) -> None:
    [error] = rejected(pack(manifest(language=language)))
    assert (error["field"], error["code"]) == ("manifest", "invalid_format")
    assert "language（zh 或 en）" in error["message"]

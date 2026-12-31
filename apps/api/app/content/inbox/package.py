"""The package a draft arrives in: a zip of `manifest.json`, `body.md` and the pictures.

It comes from outside, so it is taken whole or not at all, no size it declares is believed and
every read is bounded. Reading it needs neither the database nor storage: the command that sends
it runs the same checks. It is CPU work, to be kept off the event loop.
"""

from __future__ import annotations

import hashlib
import io
import json
import math
import re
import struct
import uuid
import zipfile
import zlib
from collections.abc import Iterator, Mapping
from dataclasses import dataclass
from typing import Any, get_args

from app.content.admin_schemas import PostInput
from app.content.admin_service import check_fields, check_publishable
from app.content.media.service import MAX_FILE_BYTES, local_media_addresses
from app.content.models import Language
from app.core.errors import ValidationFailed
from app.core.images import (
    MAX_GIF_SIDE,
    MAX_PIXELS,
    MAX_WIDTH,
    OverAllowance,
    clean_image,
    exif_orientation,
    read_image,
)
from app.core.schemas import FieldError

MAX_PACKAGE_BYTES = 20 * 1024**2
MAX_UNPACKED_BYTES = 30 * 1024**2
MAX_IMAGES = 20
MAX_MANIFEST_BYTES = 16 * 1024
MAX_BODY_BYTES = 512 * 1024
# far past what a good package holds, so that too many pictures are still reported as such
_MAX_ENTRIES = 100
_CENTRAL_RECORD = b"PK\x01\x02"

_MANIFEST = "manifest.json"
_BODY = "body.md"
_REQUIRED = frozenset({"version", "slug", "title", "summary", "images"})
_OPTIONAL = frozenset({"replace", "language"})
_PLACEHOLDER_NAME = r"[a-z0-9_-]{1,40}"
_PLACEHOLDER = re.compile(r"\{\{(" + _PLACEHOLDER_NAME + r")\}\}")
_FILE_NAME = re.compile(r"[A-Za-z0-9][A-Za-z0-9._-]{0,99}")
# of a refused name, what is enough to find the file by
_SHOWN_NAME = 60
# steps all the pictures of a package may be walked in together (`app.core.images`): five
# recordings of 6000 frames take about 180 000, an article's screenshots a few hundred
MAX_PACKAGE_STEPS = 200_000
# the address of a Markdown link or picture, and that of a picture written as a tag
_DESTINATION = re.compile(r"\]\(\s*(?:<([^<>\n]*)>|([^\s)]*))")
_IMG_TAG = re.compile(r"""<img\b(?:"[^"]*"|'[^']*'|[^<>"'])*>""", re.IGNORECASE)
_SRC = re.compile(r"""(?<![\w-])src\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))""", re.IGNORECASE)
_JOINED_BEFORE = "前面不能直接接英文字母、数字、点、下划线、连字符或另一张图片"
# as long as the address of a stored picture can be, to measure the body as it will be saved
_LONGEST_ADDRESS = f"/media/{'0' * 32}-{MAX_GIF_SIDE}x{MAX_GIF_SIDE}.webp"

NAMESPACE = uuid.uuid5(uuid.NAMESPACE_URL, "https://blog.curryxu.com/agent-drafts")


@dataclass(frozen=True)
class PackageImage:
    placeholder: str
    file: str
    data: bytes
    clean_size: int  # what uploading would store, in bytes


@dataclass(frozen=True)
class Package:
    slug: str
    title: str
    summary: str
    body: str
    images: tuple[PackageImage, ...]
    replace: bool = False
    language: Language = "zh"


class PackageRejected(Exception):
    """`errors` names everything that is wrong, in words the sender can act on."""

    def __init__(self, errors: list[dict[str, str]]) -> None:
        super().__init__("投递包不符合要求")
        self.errors = errors


def read_package(data: bytes) -> Package:
    """Raises PackageRejected, and nothing else, for anything that may not become a draft."""
    files = _unpack(data)
    manifest = _manifest(files)
    body = _body(files)
    names: dict[str, str] = manifest["images"]
    _check_names(names)

    errors: list[dict[str, str]] = []
    short = {key: manifest[key].strip() for key in ("slug", "title", "summary")}
    errors += _text_errors(short, render_body(body, dict.fromkeys(names, _LONGEST_ADDRESS)))
    used = set(_PLACEHOLDER.findall(body))
    errors += [
        _error("images", "unused_placeholder", f"正文没有用到占位名 {{{{{name}}}}}")
        for name in names
        if name not in used
    ]
    # a stored picture's address ends in its extension; publishing refuses anything added to it
    extended = set(re.findall(_PLACEHOLDER.pattern + r"\.?[A-Za-z0-9]", body))
    errors += [
        _error("body", "invalid_format", f"{{{{{name}}}}} 后面不能直接接扩展名、字母或数字")
        for name in names
        if name in extended
    ]
    joined = _joined_before(body, names)
    errors += [
        _error("body", "invalid_format", f"{{{{{name}}}}} {_JOINED_BEFORE}") for name in joined
    ]
    errors += [
        _error(
            "body", "invalid_format", f"{{{{{name}}}}} 放在图片或链接的地址里时，地址只能是它本身"
        )
        for name in _inside_an_address(body, names)
        if name not in extended and name not in joined
    ]
    images = []
    allowance = iter(range(MAX_PACKAGE_STEPS))
    for placeholder, file in names.items():
        picture = files.get(file)
        if picture is None:
            errors.append(_error(f"images/{file}", "missing_file", f"包里缺少图片 {file}"))
        else:
            try:
                checked = _check_picture(f"images/{file}", picture, allowance)
            except OverAllowance:
                message = "图片加起来太复杂，超过整包的上限；请减少图片，或者拆成两篇"
                errors.append(_error("images", "too_complex", message))
                break
            if isinstance(checked, int):
                images.append(PackageImage(placeholder, file, picture, checked))
            else:
                errors.append(checked)
    listed = {_MANIFEST, _BODY, *names.values()}
    errors += [
        _error(file, "extra_file", f"清单没有列出文件 {file}")
        for file in files
        if file not in listed
    ]
    if errors:
        raise PackageRejected(errors)
    return Package(
        **short,
        body=body,
        images=tuple(images),
        replace=manifest.get("replace", False),
        language=manifest.get("language", "zh"),
    )


def post_id(p: Package, n: int = 0) -> uuid.UUID:
    """From the content alone, so that the same package sent again is the same post.

    `n` counts up past ids whose posts were deleted. The form of the text hashed here must not
    change: stored posts are recognised by it.
    """
    content = {
        "version": 1,
        "slug": p.slug,
        "title": p.title,
        "summary": p.summary,
        "body": p.body,
        "images": {image.placeholder: _digest(image.data) for image in p.images},
        "n": n,
    }
    # left out when zh: a package stored before there was a language must keep its id
    if p.language == "en":
        content["language"] = p.language
    return uuid.uuid5(NAMESPACE, json.dumps(content, sort_keys=True, separators=(",", ":")))


def media_id(data: bytes, n: int = 0) -> uuid.UUID:
    return uuid.uuid5(NAMESPACE, f"{_digest(data)}:{n}")


def unlisted_placeholders(p: Package) -> list[str]:
    """Names written like placeholders that the manifest does not list; they stay as text."""
    listed = {image.placeholder for image in p.images}
    return [name for name in dict.fromkeys(_PLACEHOLDER.findall(p.body)) if name not in listed]


def render_body(body: str, urls: Mapping[str, str]) -> str:
    return _PLACEHOLDER.sub(lambda found: urls.get(found[1], found[0]), body)


def _digest(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def _error(field: str, code: str, message: str) -> dict[str, str]:
    return FieldError(field=field, code=code, message=message).model_dump()


def _rejected(field: str, code: str, message: str) -> PackageRejected:
    return PackageRejected([_error(field, code, message)])


def _unreadable(code: str = "corrupt", message: str = "不是完好的 zip 包") -> PackageRejected:
    return _rejected("package", code, message)


def _shown(name: str) -> str:
    """Quoted, so that no character of it acts on the line it is printed in."""
    if len(name) <= _SHOWN_NAME:
        return repr(name)
    return f"{name[:_SHOWN_NAME]!r}…"


def _joined_before(body: str, names: Mapping[str, str]) -> list[str]:
    """Names whose address, once put in, publishing would not know as a picture's."""
    urls = {name: f"/media/{n:032x}-1x1.png" for n, name in enumerate(names)}
    rendered = render_body(body, urls)
    return [
        name
        for name, url in urls.items()
        # one character before an address is all the publishing rule looks at
        if any(
            not local_media_addresses(rendered[max(found.start() - 1, 0) : found.end()])
            for found in re.finditer(re.escape(url), rendered)
        )
    ]


def _inside_an_address(body: str, names: Mapping[str, str]) -> list[str]:
    """Names written into an address with something else: what is stored there would not open."""
    addresses = [found[1] or found[2] or "" for found in _DESTINATION.finditer(body)]
    addresses += [
        found[1] or found[2] or found[3] or ""
        for tag in _IMG_TAG.finditer(body)
        for found in _SRC.finditer(tag[0])
    ]
    return [
        name
        for name in names
        if any(
            f"{{{{{name}}}}}" in address and address.strip() != f"{{{{{name}}}}}"
            for address in addresses
        )
    ]


def _unpack(data: bytes) -> dict[str, bytes]:
    """Every entry by name. Only plain files, stored or deflated, within the size limits."""
    if len(data) > MAX_PACKAGE_BYTES:
        raise _unreadable("too_large", "投递包超过 20 MB")
    # counted before the zip is opened, which would build an object for every entry it lists
    if data.count(_CENTRAL_RECORD) > _MAX_ENTRIES:
        raise _unreadable("too_many", "包里的文件太多")
    files: dict[str, bytes] = {}
    room = MAX_UNPACKED_BYTES
    try:
        with zipfile.ZipFile(io.BytesIO(data)) as archive:
            for info in archive.infolist():
                # the name as written: `filename` is already cut at a NUL
                name = info.orig_filename
                if not _FILE_NAME.fullmatch(name):
                    message = (
                        f"文件名 {_shown(name)} 不能用：包里只能平铺放文件，"
                        "文件名以字母或数字开头，只用英文字母、数字、点、下划线和连字符，"
                        "最多 100 个字符"
                    )
                    raise _unreadable("invalid_name", message)
                if name in files:
                    raise _unreadable("duplicate_name", f"包里有重名的文件 {_shown(name)}")
                if info.flag_bits & 0x1:
                    raise _unreadable("encrypted", "不接受加密的 zip 包")
                if info.compress_type not in (zipfile.ZIP_STORED, zipfile.ZIP_DEFLATED):
                    raise _unreadable("unsupported_compression", "zip 只支持存储或 deflate 压缩")
                with archive.open(info) as entry:
                    content = entry.read(room + 1)
                if len(content) > room:
                    raise _unreadable("too_large", "解开后超过 30 MB")
                room -= len(content)
                files[name] = content
    # what zipfile and zlib raise for damaged, cut off or unknown input
    # (RuntimeError includes NotImplementedError)
    except (
        zipfile.BadZipFile,
        zlib.error,
        struct.error,
        EOFError,
        OSError,
        OverflowError,
        RuntimeError,
        ValueError,
    ):
        raise _unreadable() from None
    return files


def _manifest(files: Mapping[str, bytes]) -> dict[str, Any]:
    raw = files.get(_MANIFEST)
    if raw is None:
        raise _rejected("manifest", "missing_file", "包里缺少 manifest.json")
    if len(raw) > MAX_MANIFEST_BYTES:
        raise _rejected("manifest", "too_large", "manifest.json 超过 16 KB")
    try:
        manifest = json.loads(raw.decode("utf-8-sig"))
    # ValueError covers bad UTF-8, bad JSON and a number too long to read
    except ValueError, RecursionError:
        raise _rejected("manifest", "invalid_format", "manifest.json 不是 UTF-8 的 JSON") from None

    if not (
        isinstance(manifest, dict)
        and _REQUIRED <= manifest.keys() <= _REQUIRED | _OPTIONAL
        # `true` equals 1 as well
        and type(manifest["version"]) is int
        and manifest["version"] == 1
        and all(isinstance(manifest[key], str) for key in ("slug", "title", "summary"))
        and isinstance(manifest["images"], dict)
        and all(isinstance(file, str) for file in manifest["images"].values())
        and isinstance(manifest.get("replace", False), bool)
        and manifest.get("language", "zh") in get_args(Language)
    ):
        message = (
            "manifest.json 要有且只有 version（值为 1）、slug、title、summary（文字）和 "
            "images（占位名到文件名），可另加 replace（true 或 false）和 language（zh 或 en）"
        )
        raise _rejected("manifest", "invalid_format", message)
    return manifest


def _body(files: Mapping[str, bytes]) -> str:
    raw = files.get(_BODY)
    if raw is None:
        raise _rejected("body", "missing_file", "包里缺少 body.md")
    if len(raw) > MAX_BODY_BYTES:
        raise _rejected("body", "too_large", "body.md 超过 512 KB")
    try:
        return raw.decode()
    except UnicodeDecodeError:
        raise _rejected("body", "invalid_format", "body.md 不是 UTF-8 文本") from None


def _check_names(names: Mapping[str, str]) -> None:
    """Before any name is put into a message or looked up."""
    if len(names) > MAX_IMAGES:
        raise _rejected("images", "too_many", f"图片最多 {MAX_IMAGES} 张，清单里有 {len(names)} 张")
    if not all(re.fullmatch(_PLACEHOLDER_NAME, name) for name in names):
        message = "占位名只能用小写字母、数字、下划线和连字符，最多 40 个字符"
        raise _rejected("images", "invalid_format", message)
    pictures = set(names.values())
    if not all(_FILE_NAME.fullmatch(file) for file in pictures) or pictures & {_MANIFEST, _BODY}:
        raise _rejected("images", "invalid_format", "清单里有不合规的图片文件名")
    if len(pictures) != len(names):
        raise _rejected("images", "duplicate_file", "两个占位名不能指向同一个文件")


def _text_errors(short: Mapping[str, str], body: str) -> list[dict[str, str]]:
    """The rules for saving a draft, then those for publishing it."""
    try:
        # not validated by the model: `check_fields` judges any text, surrogates included
        fields: dict[str, Any] = {**short, "body_markdown": body}
        check_fields(PostInput.model_construct(None, **fields))
        check_publishable({**short, "body_markdown": body})
    except ValidationFailed as refused:
        assert refused.extra
        errors: list[dict[str, str]] = refused.extra["errors"]  # type: ignore[assignment]
        # the package calls it `body`, as the file is named
        return [
            error | {"field": "body"} if error["field"] == "bodyMarkdown" else error
            for error in errors
        ]
    return []


def _megabytes(size: int) -> str:
    """Rounded up, so that a size over the limit never reads as the limit."""
    return f"{math.ceil(size * 10 / 1024**2) / 10:.1f} MB"


def _check_picture(field: str, data: bytes, allowance: Iterator[int]) -> int | dict[str, str]:
    """The size uploading would store, or why the picture is not taken: what uploading would
    refuse, and a photograph that would show on its side."""
    size = len(data)
    if size <= MAX_FILE_BYTES:
        if exif_orientation(data) != 1:
            message = "图片带拍摄方向标记，去掉附带信息后会歪，请先转正再投递"
            return _error(field, "rotated", message)
        try:
            # cleaning can add a padding byte to what was received
            size = len(clean_image(data, allowance).data)
        except ValidationFailed as refused:
            assert refused.extra
            errors: list[dict[str, str]] = refused.extra["errors"]  # type: ignore[assignment]
            [error] = errors
            if error["code"] == "too_large_dimensions":
                return _error(field, error["code"], _dimensions_message(data))
            return _error(field, error["code"], error["message"])
    if size > MAX_FILE_BYTES:
        return _error(field, "too_large", f"图片 {_megabytes(size)}，超过单张 5 MB")
    return size


def _dimensions_message(data: bytes) -> str:
    limits = (
        f"宽最多 {MAX_WIDTH} 像素，总像素最多 {MAX_PIXELS // 10_000} 万；"
        f"GIF 宽高最多 {MAX_GIF_SIDE} 像素"
    )
    try:
        image = read_image(data)
    except ValidationFailed:  # a GIF frame reaching too far is refused while being walked
        return f"图片尺寸超出限制（{limits}）"
    return f"图片尺寸 {image.width}×{image.height} 超出限制（{limits}）"

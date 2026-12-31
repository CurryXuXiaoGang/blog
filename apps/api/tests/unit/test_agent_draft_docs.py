"""The example in docs/agent-drafts.md is one a robot can copy."""

from __future__ import annotations

import io
import json
import re
import zipfile
from pathlib import Path

from app.content.inbox.package import read_package, unlisted_placeholders
from tests import image_samples

PAGE = Path(__file__).resolve().parents[4] / "docs" / "agent-drafts.md"
# a fence whose info string ends with the name of the file it shows
_EXAMPLE = re.compile(r"^```\w+ (manifest\.json|body\.md)\n(.*?)^```$", re.MULTILINE | re.DOTALL)


def test_投递的文章存成草稿_用法页示例能通过检查() -> None:
    examples = dict(_EXAMPLE.findall(PAGE.read_text(encoding="utf-8")))
    images = json.loads(examples["manifest.json"])["images"]
    packed = io.BytesIO()
    with zipfile.ZipFile(packed, "w") as archive:
        for name, text in examples.items():
            archive.writestr(name, text)
        for file in images.values():
            archive.writestr(file, image_samples.png(16, 8))

    package = read_package(packed.getvalue())

    assert images
    assert [image.file for image in package.images] == list(images.values())
    assert unlisted_placeholders(package) == []


def test_稿件包可以带文章语言_用法页写明取值与默认() -> None:
    page = PAGE.read_text(encoding="utf-8")
    assert '`language`（`"zh"` 或 `"en"`，不写是中文；英文文章请写 `"en"`）' in page

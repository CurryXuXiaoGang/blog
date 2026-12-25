from __future__ import annotations

import json
from pathlib import Path


def test_export_openapi__连续导出内容一致(tmp_path: Path) -> None:
    from scripts.export_openapi import main

    output1 = tmp_path / "openapi1.json"
    output2 = tmp_path / "openapi2.json"

    main(output1)
    main(output2)

    content1 = output1.read_bytes()
    content2 = output2.read_bytes()

    assert content1 == content2, "Export is not deterministic"

    # Must be valid JSON.
    data = json.loads(content1)
    assert isinstance(data, dict)

    # Must end with exactly one newline.
    assert content1.endswith(b"\n"), "Missing trailing newline"
    assert not content1.endswith(b"\n\n"), "Extra trailing newlines"

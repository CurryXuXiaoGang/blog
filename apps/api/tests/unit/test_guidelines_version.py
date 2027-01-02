"""Proves: open-writing / 作者守则页.

The web app shows the text and the API records which version was agreed to (add-open-writing
D12): the two must name the same date.
"""

from __future__ import annotations

import re
from pathlib import Path

from app.core.writers import GUIDELINES_VERSION

_SHOWN = Path(__file__).parents[3] / "web/src/features/open-writing/guidelines.ts"


def test_作者守则页__网页与后端的版本日期一致() -> None:
    shown = re.search(r"^export const VERSION = '([^']+)'$", _SHOWN.read_text("utf-8"), re.M)

    assert shown is not None, "guidelines.ts no longer states its version"
    assert shown.group(1) == GUIDELINES_VERSION

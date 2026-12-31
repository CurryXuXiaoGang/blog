"""Search finds the text that the site shows.

The samples are shared with apps/web/src/features/post-reading/searchText.test.tsx, which checks
`page` against the real renderer. `found` is there where search leaves something out on purpose:
addresses, and words that only a tag unknown to the page joins.
"""

import json
from pathlib import Path

import pytest

from app.content.search.budget import CpuBudget
from app.content.search.plain import plain_text

_SAMPLES = json.loads(
    (
        Path(__file__).parents[4] / "apps/web/src/features/post-reading/searchText.samples.json"
    ).read_text(encoding="utf-8")
)


@pytest.mark.parametrize("sample", _SAMPLES, ids=lambda sample: sample["name"])
def test_按读者看到的文字匹配__与站点显示的一致(sample: dict[str, str]) -> None:
    found = plain_text(sample["body"], CpuBudget(20))

    assert found == sample.get("found", sample["page"])
    at = 0
    for word in found.split():  # never anything that the page does not show
        at = sample["page"].index(word, at) + len(word)

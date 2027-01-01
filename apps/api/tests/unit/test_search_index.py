from __future__ import annotations

import asyncio
import re
import time
import uuid
from datetime import UTC, datetime
from typing import Any
from unittest.mock import AsyncMock

import pytest
from sqlalchemy.ext.asyncio import AsyncSession

from app.content import repositories
from app.content.search.budget import CpuBudget
from app.content.search.index import IndexedPost, SearchIndex
from app.content.search.plain import plain_text
from app.content.search.text import matches, term_patterns

_T = datetime(2026, 1, 1, tzinfo=UTC)


async def test_搜索与推荐只含已发布内容__读数据库失败后下次请求恢复(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    old, new = uuid.uuid4(), uuid.uuid4()
    versions: list[tuple[uuid.UUID, datetime, datetime, str, list[str], str, None, None, None]] = [
        (old, _T, _T, "old", [], "zh", None, None, None)
    ]
    bodies = {old: "地球", new: "火星"}
    broken = False
    read: list[str] = []

    async def list_versions(_: AsyncSession) -> Any:
        return list(versions)

    async def list_contents(_: AsyncSession, ids: list[uuid.UUID]) -> Any:
        if broken:
            raise RuntimeError("boom")
        return [(post_id, "标题", "摘要", bodies[post_id]) for post_id in ids]

    def watched(markdown: str, budget: CpuBudget) -> str:
        read.append(markdown)
        return plain_text(markdown, budget)

    monkeypatch.setattr(repositories, "list_published_versions", list_versions)
    monkeypatch.setattr(repositories, "list_contents", list_contents)
    monkeypatch.setattr("app.content.search.index.plain_text", watched)
    session = AsyncMock(spec=AsyncSession)
    index = SearchIndex()
    assert [post.body for post in await index.snapshot(session)] == ["地球"]

    versions.insert(0, (new, _T, _T, "new", [], "zh", None, None, None))
    broken = True
    for _ in range(2):  # the second one also shows that the lock was let go
        with pytest.raises(RuntimeError, match="boom"):
            await index.snapshot(session)

    broken = False
    assert [post.body for post in await index.snapshot(session)] == ["火星", "地球"]
    # what was already built is kept through the failure
    assert read == ["地球", "火星"]


@pytest.mark.parametrize("stuck", ["list_published_versions", "list_contents", "rollback"])
async def test_搜索与推荐只含已发布内容__数据库没有回音时不挡住后面的请求(
    stuck: str, monkeypatch: pytest.MonkeyPatch
) -> None:
    post_id = uuid.uuid4()
    session = AsyncMock(spec=AsyncSession)
    answers = {
        "list_published_versions": AsyncMock(
            return_value=[(post_id, _T, _T, "a", [], "zh", None, None, None)]
        ),
        "list_contents": AsyncMock(return_value=[(post_id, "标题", "摘要", "地球")]),
    }
    for name, answer in answers.items():
        monkeypatch.setattr(repositories, name, answer)

    def slow(markdown: str, budget: CpuBudget) -> str:
        time.sleep(0.3)  # longer than the limit, which is for the database only
        return plain_text(markdown, budget)

    async def no_answer(*_: object) -> None:
        await asyncio.Event().wait()

    monkeypatch.setattr("app.content.search.index.plain_text", slow)
    monkeypatch.setattr("app.content.search.index._READ_SECONDS", 0.1)
    waiting = session.rollback if stuck == "rollback" else answers[stuck]
    waiting.side_effect = no_answer
    index = SearchIndex()

    first = asyncio.create_task(index.snapshot(session))
    await asyncio.wait([first], timeout=5)
    assert first.done()
    assert isinstance(first.exception(), TimeoutError)

    waiting.side_effect = None
    assert [post.body for post in await index.snapshot(session)] == ["地球"]


async def test_按读者看到的文字匹配__一篇解析出错时只搜标题和摘要(
    monkeypatch: pytest.MonkeyPatch, caplog: pytest.LogCaptureFixture
) -> None:
    bad, good = uuid.uuid4(), uuid.uuid4()
    read: list[str] = []

    def broken(markdown: str, budget: CpuBudget) -> str:
        read.append(markdown)
        if "坏" in markdown:
            raise RuntimeError(f"cannot read {markdown}")
        return plain_text(markdown, budget)

    monkeypatch.setattr(
        repositories,
        "list_published_versions",
        AsyncMock(
            return_value=[
                (bad, _T, _T, "bad", [], "zh", None, None, None),
                (good, _T, _T, "good", [], "zh", None, None, None),
            ]
        ),
    )
    monkeypatch.setattr(
        repositories,
        "list_contents",
        AsyncMock(
            return_value=[(bad, "怪文", "摘要甲", "火星 坏"), (good, "地球", "摘要", "火星")]
        ),
    )
    monkeypatch.setattr("app.content.search.index.plain_text", broken)
    index = SearchIndex()

    for word, slug in (("怪文", "bad"), ("摘要甲", "bad"), ("火星", "good")):
        assert [post.slug for post in await _search(index, word)] == [slug]

    assert read == ["火星 坏", "火星"]  # each post once, although there were three searches
    [record] = caplog.records
    assert record.levelname == "WARNING"
    assert str(bad) in record.getMessage()
    assert "RuntimeError" in record.getMessage()
    assert record.exc_info is None
    assert "cannot read" not in caplog.text
    assert "火星" not in caplog.text


async def test_按读者看到的文字匹配__太费时的正文只搜标题和摘要(
    monkeypatch: pytest.MonkeyPatch, caplog: pytest.LogCaptureFixture
) -> None:
    slow, other = uuid.uuid4(), uuid.uuid4()
    # about 1 s of work, and the word stands before all of it
    contents = [(slow, "怪文", "摘要", "火星 " + "![" * 50_000), (other, "地球", "摘要", "火星")]
    read: list[str] = []

    def watched(markdown: str, budget: CpuBudget) -> str:
        read.append(markdown)
        return plain_text(markdown, budget)

    monkeypatch.setattr(
        repositories,
        "list_published_versions",
        AsyncMock(
            return_value=[
                (slow, _T, _T, "slow", [], "zh", None, None, None),
                (other, _T, _T, "other", [], "zh", None, None, None),
            ]
        ),
    )
    monkeypatch.setattr(repositories, "list_contents", AsyncMock(return_value=contents))
    monkeypatch.setattr("app.content.search.index.plain_text", watched)
    monkeypatch.setattr("app.content.search.index._CPU_SECONDS", 0.1)
    index = SearchIndex()

    for _ in range(2):
        found = {
            word: [post.slug for post in (await _search(index, word))] for word in ("怪文", "火星")
        }
        assert found == {"怪文": ["slow"], "火星": ["other"]}

    assert len(read) == 2  # each post once, although there were four searches
    [record] = caplog.records
    assert record.levelname == "WARNING"
    assert str(slow) in record.getMessage()
    assert re.search(r"0\.\d s", record.getMessage())
    assert "火星" not in caplog.text
    assert "![" not in caplog.text


async def test_按读者看到的文字匹配__写坏的Markdown也不出错(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    broken = [
        "火星 <!-- 没闭合的注释",
        "火星 <b class='没闭合的标签",
        "火星 <svg><select><textarea><![CDATA[ 几样叠在一起",
        "火星 [没闭合的括号](https://example.com/zzz",
        "火星 ![[[[ 图片](a](b",
        "```\n火星 没闭合的代码块",
        "火星\n\n" + "> " * 60 + "很深的引用",
        "火星\n\n" + "\n".join("  " * n + "- 很深的列表" for n in range(60)),
        "火星\n\n[^1]: [^1]\n[r]: <\n</p></div>",
        "火星 \x00\ufffd\u202e",
    ]
    ids = [uuid.uuid4() for _ in [*broken, "good"]]
    bodies = dict(zip(ids, [*broken, "地球上的火星"], strict=True))
    monkeypatch.setattr(
        repositories,
        "list_published_versions",
        AsyncMock(
            return_value=[
                (post_id, _T, _T, str(post_id), [], "zh", None, None, None) for post_id in ids
            ]
        ),
    )
    monkeypatch.setattr(
        repositories,
        "list_contents",
        AsyncMock(
            return_value=[(post_id, "怪文", "摘要", body) for post_id, body in bodies.items()]
        ),
    )
    index = SearchIndex()

    assert [post.id for post in await _search(index, "地球")] == [ids[-1]]
    # the broken ones are listed too, by their titles and by the words before the fault
    assert [post.id for post in await _search(index, "怪文")] == ids
    assert [post.id for post in await _search(index, "火星")] == ids


async def _search(index: SearchIndex, word: str) -> list[IndexedPost]:
    patterns = term_patterns(word)
    posts = await index.snapshot(AsyncMock(spec=AsyncSession))
    return [post for post in posts if matches(patterns, post.title, post.summary, post.body)]

"""The limit on searches (design D10)."""

from __future__ import annotations

from datetime import UTC, datetime, timedelta

from app.core.quota import WindowCounter

_T = datetime(2030, 1, 1, tzinfo=UTC)


def _after(seconds: float) -> datetime:
    return _T + timedelta(seconds=seconds)


def test_限流与搜索失败__超过限流后等窗口结束() -> None:
    counter = WindowCounter(60, 60)

    assert [counter.take(_T) for _ in range(60)] == [0] * 60
    assert counter.take(_T) == 60
    assert counter.take(_after(20)) == 40
    # never "wait 0 seconds" while still refusing
    assert counter.take(_after(59.9)) == 1
    assert counter.take(_after(60)) == 0


def test_限流与搜索失败__窗口从第一次搜索算起并重新计数() -> None:
    counter = WindowCounter(2, 60)

    assert [counter.take(_after(s)) for s in (100, 159)] == [0, 0]
    assert counter.take(_after(159)) == 1
    assert [counter.take(_after(s)) for s in (160, 219)] == [0, 0]
    assert counter.take(_after(219)) == 1


def test_限流与搜索失败__时钟回拨不会久等() -> None:
    counter = WindowCounter(1, 60)
    assert counter.take(_after(3600)) == 0

    assert counter.take(_T) == 0
    assert counter.take(_T) == 60

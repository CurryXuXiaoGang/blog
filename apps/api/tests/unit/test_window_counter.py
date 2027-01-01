"""The limit on searches (design D10) and the per-key one on view counts (design D15)."""

from __future__ import annotations

from datetime import UTC, datetime, timedelta

from app.core.quota import KeyedWindowCounter, WindowCounter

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


def test_限制刷阅读量__单一地址超限__第31次被拒() -> None:
    counter = KeyedWindowCounter(30, 60)

    assert [counter.take("a", _T) for _ in range(30)] == [0] * 30
    assert counter.take("a", _after(20)) == 40
    # another address has its own count
    assert counter.take("b", _after(20)) == 0


def test_限制刷阅读量__单一地址超限__过后恢复() -> None:
    counter = KeyedWindowCounter(30, 60)
    for _ in range(31):
        counter.take("a", _T)

    assert counter.take("a", _after(60)) == 0


def test_限制刷阅读量__单一地址超限__键数超过上限淘汰最旧() -> None:
    counter = KeyedWindowCounter(1, 60, max_keys=2)
    assert [counter.take(key, _T) for key in ("a", "b", "c")] == [0, 0, 0]

    assert counter.take("c", _T) == 60
    assert counter.take("a", _T) == 0


def test_限制刷阅读量__单一地址超限__仍在请求的地址不被淘汰() -> None:
    counter = KeyedWindowCounter(1, 60, max_keys=2)
    for key in ("a", "b", "a", "c"):
        counter.take(key, _T)

    assert counter.take("a", _T) == 60


def test_内存里的记录按时清除__窗口过后删除地址记录() -> None:
    counter = KeyedWindowCounter(1, 60)
    counter.take("203.0.113.7", _T)
    counter.take("203.0.113.8", _after(30))

    counter.expire(_after(60))

    assert "203.0.113.7" not in repr(list(counter._counters))
    # the window still open is kept, with what it has counted
    assert counter.take("203.0.113.8", _after(60)) == 30


def test_导出自己的内容__超过次数与未登录_查看等待时间不占次数() -> None:
    counter = KeyedWindowCounter(1, 60)
    now = datetime(2026, 12, 1, tzinfo=UTC)

    assert counter.wait("a", now) == 0
    assert counter.wait("a", now) == 0
    assert counter.take("a", now) == 0
    assert counter.wait("a", now + timedelta(seconds=10)) == 50
    assert counter.wait("b", now) == 0
    assert counter.wait("a", now + timedelta(seconds=60)) == 0

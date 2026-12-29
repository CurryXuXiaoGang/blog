"""The readers' daily traffic cap (design D12)."""

from __future__ import annotations

from datetime import datetime

from app.core.quota import DailyByteCounter


def _at(text: str) -> datetime:
    return datetime.fromisoformat(text)


def test_读者流量上限__只累计放行的字节() -> None:
    counter = DailyByteCounter(10)
    now = _at("2030-01-01T01:00:00Z")

    assert [counter.allow(size, now) for size in (6, 5, 4, 1)] == [True, False, True, False]


def test_读者流量上限__按上海日期归零() -> None:
    counter = DailyByteCounter(10)

    # 23:59:59 and the next 00:00 in Shanghai, which share a UTC day
    assert counter.allow(10, _at("2030-01-01T15:00:00Z"))
    assert not counter.allow(1, _at("2030-01-01T15:59:59Z"))
    assert counter.allow(10, _at("2030-01-01T16:00:00Z"))
    # a new UTC day is still the same Shanghai day
    assert not counter.allow(1, _at("2030-01-02T00:00:00Z"))


def test_读者流量上限__只问放不放得下不计数() -> None:
    counter = DailyByteCounter(10)
    now = _at("2030-01-01T01:00:00Z")

    assert [counter.fits(10, now) for _ in range(2)] == [True, True]
    assert counter.allow(6, now)
    assert (counter.fits(4, now), counter.fits(5, now)) == (True, False)
    # the next Shanghai day starts from nothing
    assert counter.fits(10, _at("2030-01-01T16:00:00Z"))

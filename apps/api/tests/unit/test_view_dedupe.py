"""post-views: one count a day for the same address, browser and post (design D8)."""

from __future__ import annotations

import logging
import uuid
from datetime import UTC, datetime, timedelta

import pytest

from app.content.interactions.views_service import ViewDedupe

# 23:00 on 2026-03-01 in Asia/Shanghai
_EVENING = datetime(2026, 3, 1, 15, 0, tzinfo=UTC)
_POST = uuid.UUID(int=1)


def test_当天重复打开__只记一次() -> None:
    dedupe = ViewDedupe()

    assert dedupe.first_today("203.0.113.7", "Firefox", _POST, _EVENING)
    assert not dedupe.first_today("203.0.113.7", "Firefox", _POST, _EVENING + timedelta(minutes=59))


def test_同一访问者当天只计一次__地址浏览器或文章不同各记一次() -> None:
    dedupe = ViewDedupe()
    assert dedupe.first_today("203.0.113.7", "Firefox", _POST, _EVENING)

    assert dedupe.first_today("203.0.113.8", "Firefox", _POST, _EVENING)
    assert dedupe.first_today("203.0.113.7", "Safari", _POST, _EVENING)
    assert dedupe.first_today("203.0.113.7", "Firefox", uuid.UUID(int=2), _EVENING)


def test_次日再读__再记() -> None:
    dedupe = ViewDedupe()
    assert dedupe.first_today("203.0.113.7", "Firefox", _POST, _EVENING)

    # an hour later it is the next day in Shanghai, though the same day in UTC
    assert dedupe.first_today("203.0.113.7", "Firefox", _POST, _EVENING + timedelta(hours=1))


def test_同一访问者当天只计一次__内存里没有地址和浏览器标识() -> None:
    dedupe = ViewDedupe()
    dedupe.first_today("203.0.113.7", "Firefox", _POST, _EVENING)

    held = repr(vars(dedupe))
    assert "203.0.113.7" not in held and "Firefox" not in held


def test_键满__不再计新访问者(caplog: pytest.LogCaptureFixture) -> None:
    dedupe = ViewDedupe(max_keys=2)
    assert dedupe.first_today("203.0.113.1", "Firefox", _POST, _EVENING)
    assert dedupe.first_today("203.0.113.2", "Firefox", _POST, _EVENING)

    with caplog.at_level(logging.WARNING):
        assert not dedupe.first_today("203.0.113.3", "Firefox", _POST, _EVENING)
        assert not dedupe.first_today("203.0.113.4", "Firefox", _POST, _EVENING)

    assert len(caplog.records) == 1
    assert "203.0.113" not in caplog.text and "Firefox" not in caplog.text
    # the next day starts empty
    assert dedupe.first_today("203.0.113.3", "Firefox", _POST, _EVENING + timedelta(hours=1))


def test_同一访问者当天只计一次__默认最多五万个键() -> None:
    assert ViewDedupe().max_keys == 50_000

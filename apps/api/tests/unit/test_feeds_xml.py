from __future__ import annotations

from datetime import datetime, timedelta, timezone

from app.content.feeds import service


def test_订阅源始终合法__特殊字符() -> None:
    assert service.clean_xml("A<B\ufffe\uffff\x0b & C") == "A<B & C"
    assert service.clean_xml("a\tb\n🎉") == "a\tb\n🎉"

    allowed = "a\t\n\r 中\ud7ff\ue000\ufffd\U00010000\U0010ffff"
    refused = "\x00\x08\x0b\x0c\x0e\x1f\ud800\udfff\ufffe\uffff"

    assert service.clean_xml(refused + allowed + refused) == allowed


def test_站点地图__lastmod换算为UTC并去掉秒以下() -> None:
    shanghai = timezone(timedelta(hours=8))
    at = datetime(2026, 12, 1, 7, 30, 5, 999999, tzinfo=shanghai)

    assert service.rfc3339(at) == "2026-11-30T23:30:05Z"

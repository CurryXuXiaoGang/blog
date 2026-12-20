from __future__ import annotations

from app.core.auth.ratelimit import extract_source_address, source_key


def test_extract_source_address__取倒数第1项() -> None:
    assert extract_source_address("198.51.100.9, 203.0.113.7", "10.0.0.1", 1) == "203.0.113.7"


def test_extract_source_address__取倒数第2项() -> None:
    assert extract_source_address("1.1.1.1, 203.0.113.7, 10.0.0.5", None, 2) == "203.0.113.7"


def test_extract_source_address__没有头时回退到连接地址() -> None:
    assert extract_source_address(None, "10.0.0.1", 1) == "10.0.0.1"


def test_extract_source_address__空头且无连接地址返回unknown() -> None:
    assert extract_source_address("", None, 1) == "unknown"


def test_extract_source_address__项数少于跳数回退到连接地址() -> None:
    assert extract_source_address("203.0.113.7", "10.0.0.1", 2) == "10.0.0.1"


def test_extract_source_address__带空项与IPv6() -> None:
    assert extract_source_address("2001:db8::1, ", None, 1) == "2001:db8::1"


def test_source_key__结果是64位十六进制() -> None:
    key = b"test-key-32-bytes-padding-padpad"
    result = source_key("203.0.113.7", key)
    assert len(result) == 64
    assert all(c in "0123456789abcdef" for c in result)


def test_source_key__不含地址原文() -> None:
    key = b"test-key-32-bytes-padding-padpad"
    result = source_key("203.0.113.7", key)
    assert "203.0.113.7" not in result


def test_source_key__换密钥结果不同() -> None:
    key1 = b"test-key-32-bytes-padding-padpad"
    key2 = b"other-key-32-bytes-padding-ppad!"
    result1 = source_key("203.0.113.7", key1)
    result2 = source_key("203.0.113.7", key2)
    assert result1 != result2

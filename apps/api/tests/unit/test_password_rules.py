from __future__ import annotations

from app.core.auth.passwords import password_rule_error


def test_密码规则__密码过短() -> None:
    assert password_rule_error("abc1234") == "密码至少需要 8 位"


def test_密码规则__密码缺少数字() -> None:
    assert password_rule_error("abcdefgh") == "密码需要同时包含字母和数字"


def test_密码规则__密码超过_64_位() -> None:
    # "a1" + "b" * 63 = 65 chars
    assert password_rule_error("a1" + "b" * 63) == "密码最多 64 位"


def test_密码规则__合格密码_8位() -> None:
    assert password_rule_error("abc12345") is None


def test_密码规则__合格密码_64位() -> None:
    # 62 'a' + 'b' + '1' = 64 chars
    assert password_rule_error("a" * 62 + "b1") is None


def test_密码规则__非ASCII数字不算数字() -> None:
    # Arabic-Indic digit ٣ (U+0663) is not in ASCII [0-9]; password lacks a digit
    assert password_rule_error("abcdefg٣") == "密码需要同时包含字母和数字"


def test_密码规则__多字节字符按字符数计() -> None:
    # 8 Chinese chars + "a1" = 10 Unicode code points; meets both length and content rules
    assert password_rule_error("密码密码密码密码a1") is None

from __future__ import annotations

import logging
from io import StringIO

import pytest

from app.core.email.console import ConsoleEmailSender


async def test_console_email_sender__写入固定格式的块() -> None:
    stream = StringIO()
    sender = ConsoleEmailSender(stream=stream)
    await sender.send(
        to="alice@example.com",
        subject="【curryxu】验证码",
        body="验证码是 123456，10 分钟内有效。",
    )
    expected = (
        "[dev-mail] begin\n"
        "To: alice@example.com\n"
        "Subject: 【curryxu】验证码\n"
        "Body:\n"
        "验证码是 123456，10 分钟内有效。\n"
        "[dev-mail] end\n"
    )
    assert stream.getvalue() == expected


async def test_console_email_sender__正文原样不转义() -> None:
    stream = StringIO()
    sender = ConsoleEmailSender(stream=stream)
    body1 = 'line1\nline2 <b>bold</b> "quoted" \\backslash'
    await sender.send(to="alice@example.com", subject="S1", body=body1)
    await sender.send(to="bob@example.com", subject="S2", body="hello")
    output = stream.getvalue()
    assert body1 in output
    assert output.count("[dev-mail] begin") == 2
    assert output.count("[dev-mail] end") == 2


async def test_console_email_sender__不经过logging() -> None:
    class _Counter(logging.Handler):
        def __init__(self) -> None:
            super().__init__()
            self.count = 0

        def emit(self, record: logging.LogRecord) -> None:
            self.count += 1

    root_logger = logging.getLogger()
    old_level = root_logger.level
    counter = _Counter()
    root_logger.addHandler(counter)
    root_logger.setLevel(logging.DEBUG)
    try:
        stream = StringIO()
        sender = ConsoleEmailSender(stream=stream)
        await sender.send(to="test@example.com", subject="S", body="B")
    finally:
        root_logger.removeHandler(counter)
        root_logger.setLevel(old_level)
    assert counter.count == 0


async def test_console_email_sender__缺省写stderr(capsys: pytest.CaptureFixture[str]) -> None:
    sender = ConsoleEmailSender()
    await sender.send(to="test@example.com", subject="S", body="B")
    captured = capsys.readouterr()
    assert "[dev-mail] begin" in captured.err
    assert captured.out == ""

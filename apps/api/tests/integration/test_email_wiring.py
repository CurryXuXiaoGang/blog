from __future__ import annotations

from collections.abc import Callable
from typing import Any

from app.core.email.console import ConsoleEmailSender
from app.core.email.ses import SesEmailSender


async def test_邮件发送方式__按MAIL_BACKEND选择(make_app: Callable[..., Any]) -> None:
    """app.state.email_sender 的类型必须与 MAIL_BACKEND 设置对应（design.md D12 (b)）。"""
    console_app = await make_app(mail_backend="console")
    assert isinstance(console_app.state.email_sender, ConsoleEmailSender), (
        f"MAIL_BACKEND=console 时期望 ConsoleEmailSender，"
        f"实际: {type(console_app.state.email_sender).__name__}"
    )

    ses_app = await make_app()
    assert isinstance(ses_app.state.email_sender, SesEmailSender), (
        f"MAIL_BACKEND=ses（缺省）时期望 SesEmailSender，"
        f"实际: {type(ses_app.state.email_sender).__name__}"
    )

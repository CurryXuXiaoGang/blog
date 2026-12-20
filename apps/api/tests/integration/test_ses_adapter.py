from __future__ import annotations

import time

import boto3
import botocore.stub
import pytest

from app.core.email.sender import EmailSendError
from app.core.email.ses import SesEmailSender


async def test_验证码邮件发送失败__SES拒绝发送() -> None:
    client = boto3.client(
        "sesv2",
        region_name="ap-southeast-1",
        aws_access_key_id="x",
        aws_secret_access_key="y",
    )
    with botocore.stub.Stubber(client) as stubber:
        stubber.add_client_error("send_email", "MessageRejected")
        sender = SesEmailSender(client, "no-reply@curryxu.com")
        with pytest.raises(EmailSendError) as exc_info:
            await sender.send(to="alice@example.com", subject="S", body="B")
    err_msg = str(exc_info.value)
    assert "alice@example.com" not in err_msg, (
        "EmailSendError 不应包含收件地址（BR-9 个人数据不进日志）"
    )


async def test_验证码邮件发送失败__SES超时() -> None:
    class _SlowClient:
        def send_email(self, **kwargs: object) -> dict[str, str]:
            time.sleep(0.5)
            return {"MessageId": "m1"}

    sender = SesEmailSender(_SlowClient(), "no-reply@curryxu.com", timeout_seconds=0.05)
    start = time.monotonic()
    with pytest.raises(EmailSendError):
        await sender.send(to="alice@example.com", subject="S", body="B")
    elapsed = time.monotonic() - start
    assert elapsed < 0.4, f"send 应在 0.4 秒内返回，实际耗时 {elapsed:.2f}s"


async def test_ses_adapter__发信参数() -> None:
    client = boto3.client(
        "sesv2",
        region_name="ap-southeast-1",
        aws_access_key_id="x",
        aws_secret_access_key="y",
    )
    with botocore.stub.Stubber(client) as stubber:
        stubber.add_response(
            "send_email",
            {"MessageId": "m1"},
            expected_params={
                "FromEmailAddress": "no-reply@curryxu.com",
                "Destination": {"ToAddresses": ["alice@example.com"]},
                "Content": {
                    "Simple": {
                        "Subject": {"Data": "【curryxu】验证码", "Charset": "UTF-8"},
                        "Body": {
                            "Text": {
                                "Data": "验证码是 123456，10 分钟内有效。",
                                "Charset": "UTF-8",
                            }
                        },
                    }
                },
            },
        )
        sender = SesEmailSender(client, "no-reply@curryxu.com")
        await sender.send(
            to="alice@example.com",
            subject="【curryxu】验证码",
            body="验证码是 123456，10 分钟内有效。",
        )

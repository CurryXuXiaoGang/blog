from __future__ import annotations

import logging

import pytest


async def test_协议文档表__发布失败只记日志不抛出(caplog: pytest.LogCaptureFixture) -> None:
    """publish_seed_documents_safely must return normally when the database is unreachable.

    It must log a warning that contains the exception type name but does NOT contain
    the connection-string password or the full connection URL.
    """
    from app.core.config import Settings
    from app.core.db.session import create_session_factory
    from app.core.legal.service import publish_seed_documents_safely

    db_url = "postgresql+psycopg://user:pass@127.0.0.1:1/db"
    settings = Settings(app_env="local", database_url=db_url)
    factory = create_session_factory(settings)

    with caplog.at_level(logging.WARNING, logger="app.core.legal.service"):
        # Must not raise
        await publish_seed_documents_safely(factory)

    our_records = [
        r
        for r in caplog.records
        if r.name == "app.core.legal.service" and r.levelno >= logging.WARNING
    ]
    assert len(our_records) >= 1, "Expected at least one WARNING from app.core.legal.service"

    for rec in our_records:
        msg = rec.getMessage()
        assert "OperationalError" in msg, (
            f"Warning must name the exception type 'OperationalError'; got: {msg!r}"
        )
        assert "pass" not in msg, f"Connection-string password leaked in log message: {msg!r}"
        assert db_url not in msg, f"Full connection URL leaked in log message: {msg!r}"

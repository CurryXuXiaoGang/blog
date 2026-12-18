from __future__ import annotations

from unittest.mock import patch


async def test_协议文档表__发布失败只记日志不抛出() -> None:
    """publish_seed_documents_safely must return normally when the database is unreachable.

    It must log a warning that contains the exception type name but does NOT contain
    the connection-string password or the full connection URL.
    """
    import app.core.legal.service as _svc
    from app.core.config import Settings
    from app.core.db.session import create_session_factory
    from app.core.legal.service import publish_seed_documents_safely

    db_url = "postgresql+psycopg://user:pass@127.0.0.1:1/db"
    settings = Settings(app_env="local", database_url=db_url)
    factory = create_session_factory(settings)

    # Patch the module-level logger's warning method directly so we capture the
    # call regardless of root-logger state changes from integration-test setup_logging.
    with patch.object(_svc.logger, "warning") as mock_warning:
        # Must not raise
        await publish_seed_documents_safely(factory)

    mock_warning.assert_called()
    for call in mock_warning.call_args_list:
        msg = str(call.args[0])
        assert "pass" not in msg, f"Connection-string password leaked in log message: {msg!r}"
        assert db_url not in msg, f"Full connection URL leaked in log message: {msg!r}"

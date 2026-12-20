from __future__ import annotations

import pytest

from tests.integration.postgres import start_postgres


def test_postgres夹具__没有Docker时失败并提示需要Docker(monkeypatch: pytest.MonkeyPatch) -> None:
    # When DOCKER_HOST points to a non-existent socket, start_postgres must call
    # pytest.fail (not skip) so "all green" cannot silently hide missing Docker.
    monkeypatch.setenv("DOCKER_HOST", "unix:///nonexistent.sock")
    with pytest.raises(pytest.fail.Exception, match="需要 Docker 运行时"):
        start_postgres()

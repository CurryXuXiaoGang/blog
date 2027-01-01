"""The migration task writes to the log group of the service, so what a failed migration prints is
held to the same rule: no account id. Run as deployed, `alembic upgrade head` in its own process."""

from __future__ import annotations

import asyncio
import subprocess
import sys
from pathlib import Path

import pytest
from sqlalchemy import insert
from sqlalchemy.ext.asyncio import create_async_engine

from app.core.readers.models import DeletedAccount
from tests.integration.test_migrations import _create_db, _drop_db, _make_urls

_API = Path(__file__).parents[2]
_ACCOUNT = "900000000789"  # a fake account id
_COPY = "INSERT INTO deleted_accounts (user_id) SELECT user_id FROM deleted_accounts"

_FAILING = {
    "迁移语句": f"op.execute({_COPY!r})",
    "带参数的语句": (
        "bind = op.get_bind()\n"
        "    found = bind.scalar(sa.text('SELECT user_id FROM deleted_accounts'))\n"
        "    bind.execute(sa.text('INSERT INTO deleted_accounts (user_id) VALUES (:id)'),"
        " {'id': found})"
    ),
    "驱动自己的连接": f"op.get_bind().connection.cursor().execute({_COPY!r})",
    "迁移写的日志": (
        "try:\n"
        f"        op.get_bind().connection.cursor().execute({_COPY!r})\n"
        "    except Exception:\n"
        "        logging.getLogger('alembic.runtime').exception('refused')\n"
        "        raise SystemExit(1)"
    ),
}


def _upgrade(ini: Path) -> subprocess.CompletedProcess[str]:
    return subprocess.run(
        [sys.executable, "-m", "alembic", "-c", str(ini), "upgrade", "heads"],
        cwd=_API,
        capture_output=True,
        text=True,
        timeout=120,
        check=False,
    )


@pytest.mark.parametrize("body", _FAILING.values(), ids=_FAILING)
def test_登录凭据与账号编号不外泄__迁移失败的输出不含账号编号(
    postgres_url: str, tmp_path: Path, body: str
) -> None:
    from alembic.config import Config
    from alembic.script import ScriptDirectory

    dbname = "migration_error_log"
    url, admin_url = _make_urls(postgres_url, dbname)
    versions = tmp_path / "versions"
    versions.mkdir()
    ini = tmp_path / "alembic.ini"
    ini.write_text(
        (_API / "alembic.ini")
        .read_text()
        .replace(
            "script_location = alembic\n",
            f"script_location = {_API / 'alembic'}\n"
            f"version_locations = {_API / 'alembic/versions'}:{versions}\n"
            f"sqlalchemy.url = {url}\n",
        )
    )

    async def _mark_deleted() -> None:
        engine = create_async_engine(url)
        async with engine.begin() as connection:
            await connection.execute(insert(DeletedAccount).values(user_id=_ACCOUNT))
        await engine.dispose()

    _create_db(admin_url, dbname)
    try:
        done = _upgrade(ini)
        assert done.returncode == 0, done.stderr
        asyncio.run(_mark_deleted())
        head = ScriptDirectory.from_config(Config(str(ini))).get_current_head()
        (versions / "failing.py").write_text(
            "import logging\n\nimport sqlalchemy as sa\n\nfrom alembic import op\n\n"
            f"revision = 'failing'\ndown_revision = {head!r}\n\n\n"
            f"def upgrade() -> None:\n    {body}\n"
        )

        failed = _upgrade(ini)
    finally:
        _drop_db(admin_url, dbname)

    printed = failed.stdout + failed.stderr
    assert failed.returncode != 0
    # what went wrong is still there
    assert "UniqueViolation" in printed
    assert "pk_deleted_accounts" in printed
    assert _ACCOUNT not in printed

from __future__ import annotations

import asyncio

import pytest
from sqlalchemy import text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import create_async_engine

# Migration tests are synchronous because env.py uses asyncio.run internally;
# calling asyncio.run from an already-running event loop would raise RuntimeError.

_ACCOUNT_TABLES = {"users", "auth_verification_codes", "auth_rate_limits", "legal_documents"}


def _make_urls(postgres_url: str, dbname: str) -> tuple[str, str]:
    """Return (temp_db_url, admin_url) derived from the session postgres_url."""
    parts = postgres_url.rsplit("/", 1)
    return parts[0] + f"/{dbname}", parts[0] + "/postgres"


def _create_db(admin_url: str, dbname: str) -> None:
    async def _run() -> None:
        engine = create_async_engine(admin_url, isolation_level="AUTOCOMMIT")
        async with engine.connect() as conn:
            await conn.execute(text(f"DROP DATABASE IF EXISTS {dbname}"))
            await conn.execute(text(f"CREATE DATABASE {dbname}"))
        await engine.dispose()

    asyncio.run(_run())


def _drop_db(admin_url: str, dbname: str) -> None:
    async def _run() -> None:
        engine = create_async_engine(admin_url, isolation_level="AUTOCOMMIT")
        async with engine.connect() as conn:
            await conn.execute(text(f"DROP DATABASE IF EXISTS {dbname}"))
        await engine.dispose()

    asyncio.run(_run())


def _list_tables(db_url: str) -> list[str]:
    async def _run() -> list[str]:
        engine = create_async_engine(db_url)
        async with engine.connect() as conn:
            result = await conn.execute(
                text("SELECT tablename FROM pg_tables WHERE schemaname='public'")
            )
            rows = [str(row[0]) for row in result.fetchall()]
        await engine.dispose()
        return rows

    return asyncio.run(_run())


def _versions(db_url: str) -> list[str]:
    async def _run() -> list[str]:
        engine = create_async_engine(db_url)
        async with engine.connect() as conn:
            result = await conn.execute(text("SELECT version_num FROM alembic_version"))
            rows = [str(row[0]) for row in result.fetchall()]
        await engine.dispose()
        return rows

    return asyncio.run(_run())


def test_博客数据库不保存账号数据__新库升级后没有账号表(postgres_url: str) -> None:
    """After upgrading a fresh database to head, there are no account tables."""
    from alembic.config import Config
    from alembic.script import ScriptDirectory

    from alembic import command

    dbname = "account_gone_new"
    temp_url, admin_url = _make_urls(postgres_url, dbname)
    _create_db(admin_url, dbname)
    try:
        cfg = Config("alembic.ini")
        cfg.set_main_option("sqlalchemy.url", temp_url)
        command.upgrade(cfg, "head")
        tables = _list_tables(temp_url)
        assert not _ACCOUNT_TABLES & set(tables), f"Account tables present: {sorted(tables)}"

        expected_head = ScriptDirectory.from_config(cfg).get_current_head()
        assert _versions(temp_url) == [expected_head]
    finally:
        _drop_db(admin_url, dbname)


def test_博客数据库不保存账号数据__旧库升级后账号表被删除(postgres_url: str) -> None:
    """After upgrading from 0004 to head, account tables are gone and alembic_version == head."""
    from alembic.config import Config
    from alembic.script import ScriptDirectory

    from alembic import command

    dbname = "account_gone_old"
    temp_url, admin_url = _make_urls(postgres_url, dbname)
    _create_db(admin_url, dbname)
    try:
        cfg = Config("alembic.ini")
        cfg.set_main_option("sqlalchemy.url", temp_url)
        command.upgrade(cfg, "0004")

        async def _insert() -> None:
            engine = create_async_engine(temp_url)
            async with engine.begin() as conn:
                await conn.execute(
                    text(
                        "INSERT INTO users (id, email, password_hash, nickname, timezone,"
                        " status, failed_login_count)"
                        " VALUES (gen_random_uuid(), 'old@example.com', 'x', 'old',"
                        " 'Asia/Shanghai', 1, 0)"
                    )
                )
                await conn.execute(
                    text(
                        "INSERT INTO auth_verification_codes (id, email, purpose, code_hash,"
                        " expires_at, attempts)"
                        " VALUES (gen_random_uuid(), 'old@example.com', 'register', 'x',"
                        " now(), 0)"
                    )
                )
                await conn.execute(
                    text(
                        "INSERT INTO auth_rate_limits (source_key, window_start, count)"
                        " VALUES ('203.0.113.7', now(), 1)"
                    )
                )
                await conn.execute(
                    text(
                        "INSERT INTO legal_documents (id, type, version, html_content, is_active)"
                        " VALUES (gen_random_uuid(), 'terms', '2026-12-03', '<p>x</p>', true)"
                    )
                )
            await engine.dispose()

        asyncio.run(_insert())

        command.upgrade(cfg, "head")

        tables = _list_tables(temp_url)
        for account_table in _ACCOUNT_TABLES:
            assert account_table not in tables, (
                f"Account table '{account_table}' still present after upgrade to head"
            )

        expected_head = ScriptDirectory.from_config(cfg).get_current_head()
        assert _versions(temp_url) == [expected_head]
    finally:
        _drop_db(admin_url, dbname)


def test_迁移0005__回滚往返(postgres_url: str) -> None:
    """Downgrade from head to 0004 recreates the four tables empty; re-upgrade removes them."""
    from alembic.config import Config

    from alembic import command

    dbname = "account_rollback"
    temp_url, admin_url = _make_urls(postgres_url, dbname)
    _create_db(admin_url, dbname)
    try:
        cfg = Config("alembic.ini")
        cfg.set_main_option("sqlalchemy.url", temp_url)
        command.upgrade(cfg, "head")
        command.downgrade(cfg, "0004")

        async def _check_counts() -> dict[str, int]:
            engine = create_async_engine(temp_url)
            counts: dict[str, int] = {}
            async with engine.connect() as conn:
                for tbl in _ACCOUNT_TABLES:
                    result = await conn.execute(text(f"SELECT count(*) FROM {tbl}"))  # noqa: S608
                    scalar = result.scalar()
                    counts[tbl] = int(scalar) if scalar is not None else 0
            await engine.dispose()
            return counts

        counts = asyncio.run(_check_counts())
        for tbl in _ACCOUNT_TABLES:
            assert tbl in [row for row in _list_tables(temp_url)], (
                f"Table '{tbl}' missing after downgrade to 0004"
            )
            assert counts[tbl] == 0, (
                f"Table '{tbl}' should be empty after downgrade, got {counts[tbl]}"
            )

        command.upgrade(cfg, "head")
        tables = _list_tables(temp_url)
        for account_table in _ACCOUNT_TABLES:
            assert account_table not in tables, (
                f"Account table '{account_table}' still present after re-upgrade to head"
            )
    finally:
        _drop_db(admin_url, dbname)


def test_迁移0007__回滚往返(postgres_url: str) -> None:
    """Downgrade to 0006 drops the working copy table and keeps posts; re-upgrade restores it."""
    from alembic.config import Config

    from alembic import command

    dbname = "working_copy_rollback"
    temp_url, admin_url = _make_urls(postgres_url, dbname)
    _create_db(admin_url, dbname)
    try:
        cfg = Config("alembic.ini")
        cfg.set_main_option("sqlalchemy.url", temp_url)
        command.upgrade(cfg, "head")
        assert "post_working_copies" in _list_tables(temp_url)

        command.downgrade(cfg, "0006")
        tables = _list_tables(temp_url)
        assert "post_working_copies" not in tables
        assert "posts" in tables

        command.upgrade(cfg, "head")
        assert "post_working_copies" in _list_tables(temp_url)
    finally:
        _drop_db(admin_url, dbname)


def test_迁移0008__回滚往返(postgres_url: str) -> None:
    """Downgrade to 0007 drops the image table and keeps posts; re-upgrade restores it."""
    from alembic.config import Config

    from alembic import command

    dbname = "media_rollback"
    temp_url, admin_url = _make_urls(postgres_url, dbname)
    _create_db(admin_url, dbname)
    try:
        cfg = Config("alembic.ini")
        cfg.set_main_option("sqlalchemy.url", temp_url)
        command.upgrade(cfg, "head")
        assert "media" in _list_tables(temp_url)

        command.downgrade(cfg, "0007")
        tables = _list_tables(temp_url)
        assert "media" not in tables
        assert "post_working_copies" in tables

        command.upgrade(cfg, "head")
        assert "media" in _list_tables(temp_url)
    finally:
        _drop_db(admin_url, dbname)


def test_迁移0011__回滚往返(postgres_url: str) -> None:
    """Downgrade to 0010 drops the view counts and keeps posts; re-upgrade restores it."""
    from alembic.config import Config

    from alembic import command

    dbname = "view_counts_rollback"
    temp_url, admin_url = _make_urls(postgres_url, dbname)
    _create_db(admin_url, dbname)
    try:
        cfg = Config("alembic.ini")
        cfg.set_main_option("sqlalchemy.url", temp_url)
        command.upgrade(cfg, "head")
        assert "post_view_counts" in _list_tables(temp_url)

        command.downgrade(cfg, "0010")
        tables = _list_tables(temp_url)
        assert "post_view_counts" not in tables
        assert "posts" in tables

        command.upgrade(cfg, "head")
        assert "post_view_counts" in _list_tables(temp_url)
    finally:
        _drop_db(admin_url, dbname)


def test_标签随发布生效__旧版本的写法在新结构上仍可写(postgres_url: str) -> None:
    """A rolled back application does not name the tag columns, yet can still insert and update."""
    from alembic.config import Config

    from alembic import command

    dbname = "tags_old_writes"
    temp_url, admin_url = _make_urls(postgres_url, dbname)
    _create_db(admin_url, dbname)
    try:
        cfg = Config("alembic.ini")
        cfg.set_main_option("sqlalchemy.url", temp_url)
        command.upgrade(cfg, "head")

        async def _write_and_read() -> list[list[object]]:
            engine = create_async_engine(temp_url)
            async with engine.begin() as conn:
                await conn.execute(
                    text(
                        "INSERT INTO posts (id, title, summary, body_markdown, status)"
                        " VALUES (gen_random_uuid(), 't', 's', 'b', 'draft')"
                    )
                )
                await conn.execute(text("UPDATE posts SET title = 't2'"))
                await conn.execute(
                    text("INSERT INTO post_working_copies (id) VALUES (gen_random_uuid())")
                )
                await conn.execute(text("UPDATE post_working_copies SET title = 't2', version = 2"))
                posts = await conn.execute(text("SELECT title, tags, tag_keys FROM posts"))
                copies = await conn.execute(text("SELECT title, tags FROM post_working_copies"))
                rows = [list(row) for row in (*posts.fetchall(), *copies.fetchall())]
            await engine.dispose()
            return rows

        assert asyncio.run(_write_and_read()) == [["t2", [], []], ["t2", []]]
    finally:
        _drop_db(admin_url, dbname)


def test_migrations__升级到head后alembic_version有记录(postgres_url: str) -> None:
    """After alembic upgrade head, alembic_version table contains the current head revision."""
    from alembic.config import Config
    from alembic.script import ScriptDirectory

    cfg = Config("alembic.ini")
    expected_head = ScriptDirectory.from_config(cfg).get_current_head()

    async def _check() -> list[str]:
        engine = create_async_engine(postgres_url)
        async with engine.connect() as conn:
            result = await conn.execute(text("SELECT version_num FROM alembic_version"))
            rows = [str(row[0]) for row in result.fetchall()]
        await engine.dispose()
        return rows

    rows = asyncio.run(_check())
    assert len(rows) == 1, f"Expected 1 alembic_version row, got {rows}"
    assert rows[0] == expected_head, f"Expected revision {expected_head}, got {rows[0]}"


def test_migrations__alembic_check无差异(postgres_url: str) -> None:
    """Running alembic check on a freshly upgraded DB finds no pending differences."""
    from alembic.config import Config

    from alembic import command

    # Use a separate migration_check database so the probe_table (fixture only, not in
    # migrations) does not cause a spurious "table not in model" diff.
    parts = postgres_url.rsplit("/", 1)
    migration_check_url = parts[0] + "/migration_check"
    admin_url = parts[0] + "/postgres"

    async def _create_db() -> None:
        engine = create_async_engine(admin_url, isolation_level="AUTOCOMMIT")
        async with engine.connect() as conn:
            await conn.execute(text("DROP DATABASE IF EXISTS migration_check"))
            await conn.execute(text("CREATE DATABASE migration_check"))
        await engine.dispose()

    async def _drop_db() -> None:
        engine = create_async_engine(admin_url, isolation_level="AUTOCOMMIT")
        async with engine.connect() as conn:
            await conn.execute(text("DROP DATABASE IF EXISTS migration_check"))
        await engine.dispose()

    asyncio.run(_create_db())
    try:
        cfg = Config("alembic.ini")
        cfg.set_main_option("sqlalchemy.url", migration_check_url)
        command.upgrade(cfg, "head")
        command.check(cfg)  # raises SystemExit(1) if differences are detected
    finally:
        asyncio.run(_drop_db())


def test_迁移0010__原有文章算中文_旧式插入可用_回滚往返(postgres_url: str) -> None:
    """Rows from before 0010 and inserts that do not name the column are Chinese."""
    from alembic.config import Config

    from alembic import command

    dbname = "post_language"
    temp_url, admin_url = _make_urls(postgres_url, dbname)
    tables = ("posts", "post_working_copies")

    async def _run(*statements: str) -> None:
        engine = create_async_engine(temp_url)
        try:
            async with engine.begin() as conn:
                for statement in statements:
                    await conn.execute(text(statement))
        finally:
            await engine.dispose()

    async def _rows(query: str) -> list[str]:
        engine = create_async_engine(temp_url)
        try:
            async with engine.connect() as conn:
                return [str(row[0]) for row in (await conn.execute(text(query))).fetchall()]
        finally:
            await engine.dispose()

    def _languages(table: str) -> list[str]:
        return asyncio.run(_rows(f"SELECT language FROM {table}"))  # noqa: S608

    def _has_column(table: str) -> bool:
        query = (
            "SELECT column_name FROM information_schema.columns"  # noqa: S608
            f" WHERE table_name = '{table}' AND column_name = 'language'"
        )
        return bool(asyncio.run(_rows(query)))

    old_inserts = (
        "INSERT INTO posts (id, title, summary, body_markdown, status)"
        " VALUES (gen_random_uuid(), 't', 's', 'b', 'draft')",
        "INSERT INTO post_working_copies (id) VALUES (gen_random_uuid())",
    )

    _create_db(admin_url, dbname)
    try:
        cfg = Config("alembic.ini")
        cfg.set_main_option("sqlalchemy.url", temp_url)
        command.upgrade(cfg, "0009")
        asyncio.run(_run(*old_inserts))

        command.upgrade(cfg, "head")
        for table in tables:
            assert _languages(table) == ["zh"]

        asyncio.run(_run(*old_inserts))
        for table in tables:
            assert _languages(table) == ["zh", "zh"]
            asyncio.run(_run(f"UPDATE {table} SET language = 'en'"))  # noqa: S608
            with pytest.raises(IntegrityError, match=f"ck_{table}_language"):
                asyncio.run(_run(f"UPDATE {table} SET language = 'fr'"))  # noqa: S608

        command.downgrade(cfg, "0009")
        assert not any(_has_column(table) for table in tables)

        command.upgrade(cfg, "head")
        for table in tables:
            assert _languages(table) == ["zh", "zh"]
    finally:
        _drop_db(admin_url, dbname)


def test_写作接口只对作者开放__迁移后旧行归站长(postgres_url: str) -> None:
    """Rows from before 0012 have no owner, which means the site owner; 0012 also rolls back."""
    from alembic.config import Config
    from alembic.script import ScriptDirectory

    from alembic import command

    dbname = "post_ownership"
    temp_url, admin_url = _make_urls(postgres_url, dbname)
    tables = ("posts", "post_working_copies", "media")
    indexes = {f"ix_{table}_user_id" for table in tables}

    async def _run(*statements: str) -> None:
        engine = create_async_engine(temp_url)
        try:
            async with engine.begin() as conn:
                for statement in statements:
                    await conn.execute(text(statement))
        finally:
            await engine.dispose()

    async def _column(query: str) -> list[object]:
        engine = create_async_engine(temp_url)
        try:
            async with engine.connect() as conn:
                return list((await conn.execute(text(query))).scalars().all())
        finally:
            await engine.dispose()

    def _indexes() -> set[object]:
        return set(asyncio.run(_column("SELECT indexname FROM pg_indexes")))

    def _owner_columns() -> set[object]:
        query = (
            "SELECT table_name FROM information_schema.columns"
            " WHERE table_schema = 'public' AND column_name = 'user_id'"
        )
        return set(asyncio.run(_column(query)))

    _create_db(admin_url, dbname)
    try:
        cfg = Config("alembic.ini")
        cfg.set_main_option("sqlalchemy.url", temp_url)
        assert len(ScriptDirectory.from_config(cfg).get_heads()) == 1

        command.upgrade(cfg, "0011")
        asyncio.run(
            _run(
                "INSERT INTO posts (id, title, summary, body_markdown, status)"
                " VALUES (gen_random_uuid(), 't', 's', 'b', 'draft')",
                "INSERT INTO post_working_copies (id) VALUES (gen_random_uuid())",
                "INSERT INTO media (id, ext, width, height, size_bytes)"
                " VALUES (gen_random_uuid(), 'png', 1, 1, 1)",
            )
        )

        command.upgrade(cfg, "head")
        for table in tables:
            assert asyncio.run(_column(f"SELECT user_id FROM {table}")) == [None]  # noqa: S608
        assert "authors" in _list_tables(temp_url)
        assert indexes <= _indexes()

        command.downgrade(cfg, "0011")
        assert "authors" not in _list_tables(temp_url)
        assert not _owner_columns() & set(tables)
        assert not indexes & _indexes()

        command.upgrade(cfg, "head")
        assert indexes <= _indexes()
    finally:
        _drop_db(admin_url, dbname)


def test_作者公开资料__站长的初始资料(postgres_url: str) -> None:
    """0013 gives the site owner a profile, holds profiles to the rules, and rolls back."""
    from alembic.config import Config

    from alembic import command

    dbname = "author_profiles"
    temp_url, admin_url = _make_urls(postgres_url, dbname)

    async def _run(statement: str) -> list[tuple[object, ...]]:
        engine = create_async_engine(temp_url)
        try:
            async with engine.begin() as conn:
                result = await conn.execute(text(statement))
                return [tuple(row) for row in result] if result.returns_rows else []
        finally:
            await engine.dispose()

    def _insert(handle: str, name: str, user_id: str = "NULL") -> None:
        asyncio.run(
            _run(
                "INSERT INTO author_profiles (id, user_id, handle, name)"  # noqa: S608
                f" VALUES (gen_random_uuid(), {user_id}, '{handle}', '{name}')"
            )
        )

    _create_db(admin_url, dbname)
    try:
        cfg = Config("alembic.ini")
        cfg.set_main_option("sqlalchemy.url", temp_url)
        command.upgrade(cfg, "head")
        query = "SELECT user_id, handle, name, bio FROM author_profiles"
        assert asyncio.run(_run(query)) == [(None, "curry", "curry", "")]

        _insert("linyi", "Lin", "'w1'")
        for constraint, row in (
            ("uq_author_profiles_user_id", ("second-owner", "x", "NULL")),
            ("uq_author_profiles_user_id", ("again", "x", "'w1'")),
            ("uq_author_profiles_handle", ("linyi", "x", "'w2'")),
            ("uq_author_profiles_lower_name", ("other", "LIN", "'w2'")),
            ("ck_author_profiles_handle_format", ("a", "x", "'w2'")),
            ("ck_author_profiles_handle_format", ("Big", "x", "'w2'")),
            ("ck_author_profiles_handle_format", ("a" * 31, "x", "'w2'")),
        ):
            with pytest.raises(IntegrityError, match=constraint):
                _insert(*row)

        command.downgrade(cfg, "0012")
        assert "author_profiles" not in _list_tables(temp_url)
        command.upgrade(cfg, "head")
        assert asyncio.run(_run(query)) == [(None, "curry", "curry", "")]
    finally:
        _drop_db(admin_url, dbname)


def test_迁移0014__读者表与注销标记表_回滚往返(postgres_url: str) -> None:
    """0014 adds two tables and touches nothing else; the marker holds an account id and times."""
    from alembic.config import Config

    from alembic import command

    dbname = "readers_roundtrip"
    temp_url, admin_url = _make_urls(postgres_url, dbname)

    def _columns(table: str) -> set[str]:
        async def _run() -> set[str]:
            engine = create_async_engine(temp_url)
            async with engine.connect() as conn:
                result = await conn.execute(
                    text(
                        "SELECT column_name FROM information_schema.columns WHERE table_name = :t"
                    ),
                    {"t": table},
                )
                names = {str(row[0]) for row in result.fetchall()}
            await engine.dispose()
            return names

        return asyncio.run(_run())

    _create_db(admin_url, dbname)
    try:
        cfg = Config("alembic.ini")
        cfg.set_main_option("sqlalchemy.url", temp_url)
        command.upgrade(cfg, "0013")
        before = set(_list_tables(temp_url))

        for _ in range(2):
            command.upgrade(cfg, "0014")
            assert set(_list_tables(temp_url)) == before | {"readers", "deleted_accounts"}
            assert _columns("deleted_accounts") == {"user_id", "created_at", "updated_at"}
            assert _columns("readers") == {
                "id",
                "user_id",
                "nickname",
                "nickname_rev",
                "trusted",
                "blocked_at",
                "created_at",
                "updated_at",
            }

            command.downgrade(cfg, "0013")
            assert set(_list_tables(temp_url)) == before
    finally:
        _drop_db(admin_url, dbname)


def test_迁移0015__点赞与收藏两张表_回滚往返(postgres_url: str) -> None:
    """0015 adds two tables and touches nothing else; going back leaves the posts alone."""
    from alembic.config import Config

    from alembic import command

    dbname = "reactions_roundtrip"
    temp_url, admin_url = _make_urls(postgres_url, dbname)

    def _fetch(query: str) -> list[tuple[str, ...]]:
        async def _run() -> list[tuple[str, ...]]:
            engine = create_async_engine(temp_url)
            async with engine.begin() as conn:
                result = await conn.execute(text(query))
                rows = [tuple(map(str, row)) for row in result] if result.returns_rows else []
            await engine.dispose()
            return rows

        return asyncio.run(_run())

    _create_db(admin_url, dbname)
    try:
        cfg = Config("alembic.ini")
        cfg.set_main_option("sqlalchemy.url", temp_url)
        command.upgrade(cfg, "0014")
        before = set(_list_tables(temp_url))
        _fetch(
            "INSERT INTO posts (id, title, summary, body_markdown, status)"
            " VALUES (gen_random_uuid(), 't', 's', 'b', 'draft')"
        )

        for _ in range(2):
            command.upgrade(cfg, "0015")
            assert set(_list_tables(temp_url)) == before | {"post_likes", "post_favorites"}
            for table in ("post_likes", "post_favorites"):
                columns = _fetch(
                    "SELECT column_name FROM information_schema.columns"  # noqa: S608
                    f" WHERE table_name = '{table}'"
                )
                assert set(columns) == {
                    ("post_id",),
                    ("user_id",),
                    ("created_at",),
                    ("updated_at",),
                }
                definitions = {
                    name: definition
                    for name, definition in _fetch(
                        "SELECT conname, pg_get_constraintdef(oid) FROM pg_constraint"  # noqa: S608
                        f" WHERE conrelid = '{table}'::regclass AND contype IN ('p', 'f')"
                        " UNION ALL SELECT indexname, indexdef FROM pg_indexes"
                        f" WHERE tablename = '{table}' AND indexname LIKE 'ix_%'"
                    )
                }
                assert definitions == {
                    f"pk_{table}": "PRIMARY KEY (post_id, user_id)",
                    f"fk_{table}_post_id_posts": "FOREIGN KEY (post_id) REFERENCES posts(id)",
                    f"ix_{table}_user_id": f"CREATE INDEX ix_{table}_user_id"
                    f" ON public.{table} USING btree (user_id)",
                }
                _fetch(f"INSERT INTO {table} (post_id, user_id) SELECT id, 'u' FROM posts")  # noqa: S608

            # compared at the head: the models also hold what later migrations add
            command.upgrade(cfg, "head")
            command.check(cfg)  # the models say the same as the migrations
            command.downgrade(cfg, "0014")
            assert set(_list_tables(temp_url)) == before
            assert _fetch("SELECT count(*) FROM posts") == [("1",)]
    finally:
        _drop_db(admin_url, dbname)


def test_退出后只保留主页地址_删除全部内容__迁移后旧行保留(postgres_url: str) -> None:
    """0016 adds retired handles and when an image left storage, and keeps the rows before it."""
    from alembic.config import Config

    from alembic import command

    dbname = "author_data_rights"
    temp_url, admin_url = _make_urls(postgres_url, dbname)

    async def _run(statement: str) -> list[tuple[object, ...]]:
        engine = create_async_engine(temp_url)
        try:
            async with engine.begin() as conn:
                result = await conn.execute(text(statement))
                return [tuple(row) for row in result] if result.returns_rows else []
        finally:
            await engine.dispose()

    _create_db(admin_url, dbname)
    try:
        cfg = Config("alembic.ini")
        cfg.set_main_option("sqlalchemy.url", temp_url)
        command.upgrade(cfg, "0015")
        asyncio.run(
            _run(
                "INSERT INTO media (id, ext, width, height, size_bytes)"
                " VALUES (gen_random_uuid(), 'png', 1, 1, 1)"
            )
        )

        command.upgrade(cfg, "0016")
        assert asyncio.run(_run("SELECT ext, object_removed_at FROM media")) == [("png", None)]
        asyncio.run(_run("INSERT INTO retired_handles (handle) VALUES ('linyi')"))
        rows = asyncio.run(_run("SELECT handle, created_at, updated_at FROM retired_handles"))
        assert rows[0][0] == "linyi" and None not in rows[0]
        with pytest.raises(IntegrityError, match="pk_retired_handles"):
            asyncio.run(_run("INSERT INTO retired_handles (handle) VALUES ('linyi')"))

        command.downgrade(cfg, "0015")
        assert "retired_handles" not in _list_tables(temp_url)
        command.upgrade(cfg, "0016")
        assert asyncio.run(_run("SELECT object_removed_at FROM media")) == [(None,)]
    finally:
        _drop_db(admin_url, dbname)


def test_全站每天阅读总数__迁移0018升降级(postgres_url: str) -> None:
    """0018 adds the site's total of each day, and rolls back."""
    from alembic.config import Config

    from alembic import command

    dbname = "site_view_days"
    temp_url, admin_url = _make_urls(postgres_url, dbname)

    async def _run(statement: str) -> list[tuple[object, ...]]:
        engine = create_async_engine(temp_url)
        try:
            async with engine.begin() as conn:
                result = await conn.execute(text(statement))
                return [tuple(row) for row in result] if result.returns_rows else []
        finally:
            await engine.dispose()

    _create_db(admin_url, dbname)
    try:
        cfg = Config("alembic.ini")
        cfg.set_main_option("sqlalchemy.url", temp_url)
        command.upgrade(cfg, "0016")
        assert "site_view_days" not in _list_tables(temp_url)

        command.upgrade(cfg, "0018")
        asyncio.run(_run("INSERT INTO site_view_days (day, views) VALUES ('2026-01-01', 1)"))
        assert asyncio.run(_run("SELECT views FROM site_view_days")) == [(1,)]
        with pytest.raises(IntegrityError, match="pk_site_view_days"):
            asyncio.run(_run("INSERT INTO site_view_days (day, views) VALUES ('2026-01-01', 1)"))

        command.downgrade(cfg, "0016")
        assert "site_view_days" not in _list_tables(temp_url)
        assert "post_view_counts" in _list_tables(temp_url)
    finally:
        _drop_db(admin_url, dbname)


def test_开放写作开关__迁移0021只加守则版本列与两列的停写表_回滚往返(postgres_url: str) -> None:
    """Existing writers survive with no guidelines version; `writing_stops` keeps two things."""
    from alembic.config import Config

    from alembic import command

    dbname = "open_writing_rollback"
    temp_url, admin_url = _make_urls(postgres_url, dbname)
    _create_db(admin_url, dbname)

    async def _run(sql: str) -> list[tuple[object, ...]]:
        engine = create_async_engine(temp_url)
        try:
            async with engine.begin() as conn:
                result = await conn.execute(text(sql))
                return [tuple(row) for row in result.fetchall()] if result.returns_rows else []
        finally:  # a refused statement too: its connection would keep the database in use
            await engine.dispose()

    def _columns(table: str) -> list[tuple[object, ...]]:
        return asyncio.run(
            _run(
                "SELECT column_name, data_type, is_nullable FROM information_schema.columns"  # noqa: S608
                f" WHERE table_name = '{table}' ORDER BY column_name"
            )
        )

    try:
        cfg = Config("alembic.ini")
        cfg.set_main_option("sqlalchemy.url", temp_url)
        command.upgrade(cfg, "0020")
        before = _columns("authors")
        asyncio.run(_run("INSERT INTO authors (user_id) VALUES ('writer-before')"))

        command.upgrade(cfg, "head")
        assert _columns("authors") == sorted([*before, ("guidelines_version", "text", "YES")])
        assert asyncio.run(_run("SELECT user_id, guidelines_version FROM authors")) == [
            ("writer-before", None)
        ]
        assert _columns("writing_stops") == [
            ("stopped_at", "timestamp with time zone", "NO"),
            ("user_id", "text", "NO"),
        ]
        insert = "INSERT INTO writing_stops (user_id, stopped_at) VALUES "
        asyncio.run(_run(insert + "('a', '2027-01-02 00:00:00+00')"))
        with pytest.raises(IntegrityError, match="uq_writing_stops_stopped_at"):
            asyncio.run(_run(insert + "('b', '2027-01-02 00:00:00+00')"))
        with pytest.raises(IntegrityError, match="pk_writing_stops"):
            asyncio.run(_run(insert + "('a', '2027-01-02 00:00:01+00')"))
        with pytest.raises(IntegrityError, match="ck_writing_stops_user_id_not_empty"):
            asyncio.run(_run(insert + "('', '2027-01-02 00:00:02+00')"))

        command.downgrade(cfg, "0020")
        assert "writing_stops" not in _list_tables(temp_url)
        assert _columns("authors") == before

        command.upgrade(cfg, "head")
        assert "writing_stops" in _list_tables(temp_url)
    finally:
        _drop_db(admin_url, dbname)


def test_迁移0019__回滚往返(postgres_url: str) -> None:
    """Downgrade to 0018 drops the review table and keeps working copies; re-upgrade restores it."""
    from alembic.config import Config

    from alembic import command

    dbname = "post_reviews_rollback"
    temp_url, admin_url = _make_urls(postgres_url, dbname)
    _create_db(admin_url, dbname)
    try:
        cfg = Config("alembic.ini")
        cfg.set_main_option("sqlalchemy.url", temp_url)
        command.upgrade(cfg, "head")
        assert "post_reviews" in _list_tables(temp_url)

        command.downgrade(cfg, "0018")
        tables = _list_tables(temp_url)
        assert "post_reviews" not in tables
        assert "post_working_copies" in tables

        command.upgrade(cfg, "head")
        assert "post_reviews" in _list_tables(temp_url)
    finally:
        _drop_db(admin_url, dbname)


def test_维护自己的资料__迁移0020的约束与回滚往返(postgres_url: str) -> None:
    """0020 holds a proposed name and bio to three shapes, and rolls back to the table as before."""
    from alembic.config import Config

    from alembic import command

    dbname = "profile_proposals"
    temp_url, admin_url = _make_urls(postgres_url, dbname)

    async def _run(statement: str) -> list[tuple[object, ...]]:
        engine = create_async_engine(temp_url)
        try:
            async with engine.begin() as conn:
                result = await conn.execute(text(statement))
                return [tuple(row) for row in result] if result.returns_rows else []
        finally:
            await engine.dispose()

    def _shape() -> list[tuple[object, ...]]:
        return asyncio.run(
            _run(
                "SELECT column_name, data_type || ' ' || is_nullable || ' '"
                " || coalesce(column_default, '') FROM information_schema.columns"
                " WHERE table_name = 'author_profiles'"
                " UNION ALL SELECT conname, pg_get_constraintdef(oid) FROM pg_constraint"
                " WHERE conrelid = 'author_profiles'::regclass"
                " UNION ALL SELECT indexname, indexdef FROM pg_indexes"
                " WHERE tablename = 'author_profiles' ORDER BY 1, 2"
            )
        )

    def _propose(handle: str, name: str, bio: str, at: str, reason: str) -> None:
        asyncio.run(
            _run(
                "INSERT INTO author_profiles (id, user_id, handle, name,"  # noqa: S608
                " proposed_name, proposed_bio, proposed_at, proposal_reason)"
                f" VALUES (gen_random_uuid(), '{handle}', '{handle}', '{handle}',"
                f" {name}, {bio}, {at}, {reason})"
            )
        )

    _create_db(admin_url, dbname)
    try:
        cfg = Config("alembic.ini")
        cfg.set_main_option("sqlalchemy.url", temp_url)
        command.upgrade(cfg, "0019")
        before = _shape()
        rows = "SELECT user_id, handle, name, bio FROM author_profiles"

        command.upgrade(cfg, "0020")
        null = "NULL"
        _propose("none", null, null, null, null)
        _propose("pending", "'New'", "''", "now()", null)
        _propose("returned", "'Same'", "''", null, "'why'")

        for handle, shape in (
            # half a proposal
            ("half", ("'x'", null, "now()", null)),
            # neither waiting nor returned
            ("neither", ("'x'", "''", null, null)),
            # both waiting and returned
            ("both", ("'x'", "''", "now()", "'why'")),
            # waiting or returned with nothing proposed
            ("nothing", (null, null, "now()", null)),
        ):
            with pytest.raises(IntegrityError, match="ck_author_profiles_proposal_shape"):
                _propose(handle, *shape)

        # only waiting names are held, whatever their case
        with pytest.raises(IntegrityError, match="uq_author_profiles_lower_proposed_name"):
            _propose("second", "'NEW'", "''", "now()", null)
        _propose("again", "'same'", "''", "now()", null)

        # compared at the head: the models also hold what later migrations add
        command.upgrade(cfg, "head")
        command.check(cfg)  # the models say the same as the migrations
        kept = asyncio.run(_run(rows))
        command.downgrade(cfg, "0019")
        assert _shape() == before
        assert asyncio.run(_run(rows)) == kept
        command.upgrade(cfg, "head")
    finally:
        _drop_db(admin_url, dbname)


def test_migrations__author_follows_升级降级再升级(postgres_url: str) -> None:
    """0022 adds one table and touches nothing else; going back drops it."""
    from alembic.config import Config

    from alembic import command

    dbname = "author_follows_roundtrip"
    temp_url, admin_url = _make_urls(postgres_url, dbname)

    def _fetch(query: str) -> list[tuple[str, ...]]:
        async def _run() -> list[tuple[str, ...]]:
            engine = create_async_engine(temp_url)
            async with engine.begin() as conn:
                result = await conn.execute(text(query))
                rows = [tuple(map(str, row)) for row in result]
            await engine.dispose()
            return rows

        return asyncio.run(_run())

    _create_db(admin_url, dbname)
    try:
        cfg = Config("alembic.ini")
        cfg.set_main_option("sqlalchemy.url", temp_url)
        command.upgrade(cfg, "0021")
        before = set(_list_tables(temp_url))

        for _ in range(2):
            command.upgrade(cfg, "0022")
            assert set(_list_tables(temp_url)) == before | {"author_follows"}
            columns = _fetch(
                "SELECT column_name FROM information_schema.columns"
                " WHERE table_name = 'author_follows'"
            )
            assert set(columns) == {
                ("user_id",),
                ("author_id",),
                ("created_at",),
                ("updated_at",),
            }
            definitions = {
                name: definition
                for name, definition in _fetch(
                    "SELECT conname, pg_get_constraintdef(oid) FROM pg_constraint"
                    " WHERE conrelid = 'author_follows'::regclass AND contype IN ('p', 'f')"
                    " UNION ALL SELECT indexname, indexdef FROM pg_indexes"
                    " WHERE tablename = 'author_follows' AND indexname LIKE 'ix_%'"
                )
            }
            assert definitions == {
                "pk_author_follows": "PRIMARY KEY (user_id, author_id)",
                "fk_author_follows_author_id_author_profiles": "FOREIGN KEY (author_id)"
                " REFERENCES author_profiles(id) ON DELETE CASCADE",
                "ix_author_follows_user_id": "CREATE INDEX ix_author_follows_user_id"
                " ON public.author_follows USING btree (user_id)",
                "ix_author_follows_author_id": "CREATE INDEX ix_author_follows_author_id"
                " ON public.author_follows USING btree (author_id)",
            }

            # compared at the head: the models also hold what later migrations add
            command.upgrade(cfg, "head")
            command.check(cfg)  # the models say the same as the migrations
            command.downgrade(cfg, "0021")
            assert set(_list_tables(temp_url)) == before
    finally:
        _drop_db(admin_url, dbname)

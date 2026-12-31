"""PostgreSQL quotes the row it refuses in the DETAIL of its error, which hide_parameters leaves in.
None of it reaches the log, whoever writes the error there."""

from __future__ import annotations

import logging
import uuid
from collections.abc import Callable, Iterator
from datetime import UTC, datetime

import pytest
from sqlalchemy import insert
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.content.authors.models import AuthorProfile
from app.content.interactions.models import PostFavorite, PostLike
from app.content.models import Post
from app.core.db.base import Base
from app.core.readers import Reader
from app.core.readers.models import DeletedAccount
from app.core.writers import AuthorAccount
from tests.integration.admin_client import build_app
from tests.integration.posts_factory import make_post
from tests.service_logs import served

_ACCOUNT = "900000000789"  # a fake account id
_T = datetime(2026, 1, 1, tzinfo=UTC)

_KEYED: dict[str, tuple[type[Base], Callable[[uuid.UUID], dict[str, object]]]] = {
    "uq_readers_user_id": (Reader, lambda _: {"user_id": _ACCOUNT}),
    "pk_deleted_accounts": (DeletedAccount, lambda _: {"user_id": _ACCOUNT}),
    "pk_authors": (AuthorAccount, lambda _: {"user_id": _ACCOUNT}),
    "uq_author_profiles_user_id": (
        AuthorProfile,
        lambda _: {"user_id": _ACCOUNT, "handle": uuid.uuid4().hex[:30], "name": uuid.uuid4().hex},
    ),
    "pk_post_likes": (PostLike, lambda post: {"post_id": post, "user_id": _ACCOUNT}),
    "pk_post_favorites": (PostFavorite, lambda post: {"post_id": post, "user_id": _ACCOUNT}),
}


@pytest.fixture(autouse=True)
def _restore_log_level() -> Iterator[None]:
    level = logging.getLogger().level
    yield
    logging.getLogger().setLevel(level)


async def _logged_by_the_service(
    postgres_url: str,
    capsys: pytest.CaptureFixture[str],
    write: Callable[[AsyncSession], object],
) -> str:
    """What the running service logs when a request ends in the error of `write`."""
    app = build_app(postgres_url, log_level="DEBUG")

    @app.get("/refused")
    async def _refused() -> None:
        async with app.state.session_factory() as session:
            result = write(session)
            if result is not None:
                await session.execute(result)
            await session.flush()

    async with served(app) as client:
        response = await client.get("/refused")
    assert response.status_code == 500
    assert _ACCOUNT not in response.text
    captured = capsys.readouterr()
    return captured.out + captured.err


@pytest.mark.parametrize("by", ["ORM写入", "语句写入"])
@pytest.mark.parametrize("constraint", _KEYED)
async def test_登录凭据与账号编号不外泄__账号编号重复时日志不含它(
    postgres_url: str,
    db_session: AsyncSession,
    capsys: pytest.CaptureFixture[str],
    constraint: str,
    by: str,
) -> None:
    post = await make_post(db_session, "hello", published_at=_T)
    model, values = _KEYED[constraint]
    db_session.add(model(**values(post.id)))
    await db_session.commit()
    row = values(post.id)

    logged = await _logged_by_the_service(
        postgres_url,
        capsys,
        lambda session: session.add(model(**row)) if by == "ORM写入" else insert(model).values(row),
    )

    # the refusal is there with its constraint, as the database error and as SQLAlchemy's
    assert "unhandled error" in logged
    assert "psycopg.errors.UniqueViolation" in logged
    assert "sqlalchemy.exc.IntegrityError" in logged
    assert constraint in logged
    assert "DETAIL: [redacted]" in logged
    assert _ACCOUNT not in logged


async def test_登录凭据与账号编号不外泄__约束不符时日志不含整行(
    postgres_url: str, db_session: AsyncSession, capsys: pytest.CaptureFixture[str]
) -> None:
    # the row is quoted with its line breaks, and the account id comes after them
    row = {
        "title": "标题",
        "summary": "摘要",
        "body_markdown": "first\n\nsecond\nHINT: third",
        "status": "no such status",
        "published_at": _T,
        "user_id": _ACCOUNT,
    }
    logged = await _logged_by_the_service(
        postgres_url, capsys, lambda session: session.add(Post(**row))
    )

    assert "ck_posts_status" in logged
    assert "DETAIL: [redacted]" in logged
    for quoted in (_ACCOUNT, "Failing row", "second", "third"):
        assert quoted not in logged


@pytest.mark.parametrize(
    "name", ["uvicorn.error", "sqlalchemy.pool", "asyncio", "app.content.interactions.cleanup"]
)
async def test_登录凭据与账号编号不外泄__各处写下的数据库错误(
    postgres_url: str, db_session: AsyncSession, capsys: pytest.CaptureFixture[str], name: str
) -> None:
    build_app(postgres_url, log_level="DEBUG")  # installs the service's logging
    db_session.add(DeletedAccount(user_id=_ACCOUNT))
    await db_session.commit()
    logger = logging.getLogger(name)
    try:
        await db_session.execute(insert(DeletedAccount).values(user_id=_ACCOUNT))
    except IntegrityError as error:
        assert _ACCOUNT in str(error)  # what has to be kept out
        logger.error("with its traceback", exc_info=error)
        logger.error("as text: %s", error)
        logger.error("as repr: %r", error.orig)
        try:
            raise ExceptionGroup("several", [error])
        except ExceptionGroup:
            logger.exception("in a group")
    await db_session.rollback()

    logged = capsys.readouterr().out
    for written in ("with its traceback", "as text", "as repr", "in a group"):
        assert written in logged
    assert "pk_deleted_accounts" in logged
    assert _ACCOUNT not in logged

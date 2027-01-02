"""PostgreSQL quotes the row it refuses in the DETAIL of its error, which hide_parameters leaves in.
None of it reaches the log, whoever writes the error there: the engines of the service strip it from
their errors, and the log filter cuts it from those of any other connection."""

from __future__ import annotations

import logging
import uuid
from collections.abc import Callable, Iterator
from datetime import UTC, datetime

import pytest
from sqlalchemy import insert
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession, create_async_engine

from app.content.authors.models import AuthorProfile
from app.content.follows.models import AuthorFollow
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
_AUTHOR = uuid.uuid4()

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
    "pk_author_follows": (AuthorFollow, lambda _: {"user_id": _ACCOUNT, "author_id": _AUTHOR}),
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
    # a follow needs an author to point at
    db_session.add(
        AuthorProfile(id=_AUTHOR, user_id="900000000111", handle="followed", name="followed")
    )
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
    assert "DETAIL" not in logged
    assert _ACCOUNT not in logged


# text a reader of the log takes for the end of the quoted row
_ENDINGS = {
    "换行": "first\n\nsecond\nHINT: third",
    "像SQL行": "first\n[SQL: second]\nthird",
    "像异常链": "first\n\nThe above exception was second\n\nthird",
    "与异常链的整句相同": (
        "first\n\nThe above exception was the direct cause of the following exception:\n\n"
        "second\n[SQL: third]"
    ),
}


def _refused_post(body: str) -> dict[str, object]:
    """A post whose row is quoted in full, the account id after the text."""
    return {
        "title": "标题",
        "summary": "摘要",
        "body_markdown": body,
        "status": "no such status",
        "published_at": _T,
        "user_id": _ACCOUNT,
    }


@pytest.mark.parametrize("body", _ENDINGS.values(), ids=_ENDINGS)
async def test_登录凭据与账号编号不外泄__约束不符时日志不含整行(
    postgres_url: str, db_session: AsyncSession, capsys: pytest.CaptureFixture[str], body: str
) -> None:
    logged = await _logged_by_the_service(
        postgres_url, capsys, lambda session: session.add(Post(**_refused_post(body)))
    )

    assert "ck_posts_status" in logged
    assert "[SQL: INSERT INTO posts" in logged
    for quoted in (_ACCOUNT, "Failing row", "second", "third"):
        assert quoted not in logged


@pytest.mark.parametrize("body", _ENDINGS.values(), ids=_ENDINGS)
async def test_登录凭据与账号编号不外泄__别的连接的报错也不含整行(
    postgres_url: str, db_session: AsyncSession, capsys: pytest.CaptureFixture[str], body: str
) -> None:
    build_app(postgres_url, log_level="DEBUG")  # installs the service's logging
    engine = create_async_engine(postgres_url, hide_parameters=True)
    try:
        async with engine.connect() as connection:
            with pytest.raises(IntegrityError) as refused:
                await connection.execute(insert(Post).values(_refused_post(body)))
    finally:
        await engine.dispose()
    assert _ACCOUNT in str(refused.value)  # what has to be kept out
    logger = logging.getLogger("app")
    logger.error("with its traceback", exc_info=refused.value)
    logger.error("as text: %s", refused.value)
    logger.error("as repr: %r", refused.value.orig)

    logged = capsys.readouterr().out
    assert logged.count("ck_posts_status") == 3
    assert logged.count("DETAIL: [redacted]") == 3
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
    with pytest.raises(IntegrityError) as refused:
        await db_session.execute(insert(DeletedAccount).values(user_id=_ACCOUNT))
    await db_session.rollback()
    error = refused.value
    logger.error("with its traceback", exc_info=error)
    logger.error("as text: %s", error)
    logger.error("as repr: %r", error.orig)
    try:
        raise ExceptionGroup("several", [error, ValueError("the one after it")])
    except ExceptionGroup:
        logger.exception("in a group")

    logged = capsys.readouterr().out
    for written in ("with its traceback", "as text", "as repr", "in a group"):
        assert written in logged
    assert "pk_deleted_accounts" in logged
    assert "the one after it" in logged  # the rest of a group stays readable
    assert _ACCOUNT not in logged

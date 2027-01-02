"""A writer hands a post in for review and takes it back; readers see no change from either."""

from __future__ import annotations

import json
import uuid
from collections.abc import AsyncIterator, Callable, Iterator
from contextlib import asynccontextmanager
from datetime import UTC, datetime, timedelta
from typing import Any

import httpx
import pytest
from fastapi import FastAPI
from moto import mock_aws
from sqlalchemy import func, select, text
from sqlalchemy.ext.asyncio import AsyncSession

from app.content.models import PostWorkingCopy
from app.content.review.models import PostReview
from tests.integration.admin_client import (
    AUTHOR,
    WRITER,
    WRITER_B,
    add_writer,
    admin_client,
    build_app,
    same_app_client,
)
from tests.integration.overlap import overlapped
from tests.integration.posts_factory import make_post
from tests.integration.test_media_serving import BUCKET, ENDPOINT, _upload

_POSTS = "/api/v1/admin/posts"
_MEDIA = "/api/v1/admin/media"
_PUBLIC = "/api/v1/posts"
_T0 = datetime(2026, 1, 1, tzinfo=UTC)
_NOW = datetime(2030, 1, 1, 15, 0, tzinfo=UTC)
_CONTENT = {"slug": "hello", "title": "标题", "summary": "摘要", "body_markdown": "正文"}
_REASON = "请注明出处"


@pytest.fixture(autouse=True)
async def _writers(db_session: AsyncSession) -> None:
    for writer in (WRITER, WRITER_B):
        await add_writer(db_session, writer)


@pytest.fixture
def app(postgres_url: str) -> Iterator[FastAPI]:
    """The app with an image bucket, moto's, and a clock that stands still."""
    with mock_aws():
        app = build_app(
            postgres_url, media_bucket=BUCKET, s3_endpoint_url=ENDPOINT, open_writing=True
        )
        app.state.clock = lambda: _NOW
        yield app


@pytest.fixture
async def writer(app: FastAPI, postgres_url: str) -> AsyncIterator[httpx.AsyncClient]:
    async with admin_client(postgres_url, app=app, sub=WRITER) as client:
        yield client


@pytest.fixture
async def owner(writer: httpx.AsyncClient, app: FastAPI) -> AsyncIterator[httpx.AsyncClient]:
    """The site owner, in the app that `writer` keeps running."""
    async with same_app_client(app, sub=AUTHOR) as client:
        yield client


async def _draft(
    session: AsyncSession, *, user_id: str | None = WRITER, **columns: object
) -> uuid.UUID:
    copy = PostWorkingCopy(**(_CONTENT | {"user_id": user_id, "version": 3} | columns))
    session.add(copy)
    await session.commit()
    return copy.id


async def _published(
    session: AsyncSession, *, status: str = "published", body: str = "正文", **edits: Any
) -> uuid.UUID:
    """The writer's post at /posts/hello/, its working copy differing from it only by `edits`."""
    post = await make_post(
        session,
        "hello",
        status=status,
        published_at=_T0,
        title="标题",
        body=body,
        user_id=WRITER,
    )
    return await _draft(session, id=post.id, **edits)


async def _drafts(session: AsyncSession, count: int) -> list[uuid.UUID]:
    """Complete drafts of the writer, each at its own address."""
    return [await _draft(session, slug=f"post-{n}") for n in range(count)]


async def _returned(session: AsyncSession, post_id: uuid.UUID) -> None:
    session.add(
        PostReview(
            post_id=post_id,
            user_id=WRITER,
            submission_id=uuid.uuid4(),
            state="returned",
            version=2,
            submitted_at=_T0,
            reason=_REASON,
        )
    )
    await session.commit()


async def _send(
    client: httpx.AsyncClient, action: str, post_id: uuid.UUID, version: int = 3
) -> httpx.Response:
    return await client.post(f"{_POSTS}/{post_id}/{action}", json={"version": version})


async def _rows(session: AsyncSession) -> list[dict[str, Any]]:
    """Every review as stored now."""
    rows = (await session.execute(select(*PostReview.__table__.columns))).mappings().all()
    await session.rollback()
    return [dict(row) for row in rows]


def _pending(at: datetime = _NOW) -> dict[str, object]:
    return {
        "state": "pending",
        "submittedAt": at.isoformat().replace("+00:00", "Z"),
        "reason": None,
    }


def _refused(response: httpx.Response, status: int, code: str) -> None:
    assert response.status_code == status, response.text
    assert response.headers["content-type"].startswith("application/problem+json")
    assert response.json()["code"] == code


def _field_errors(response: httpx.Response, code: str = "validation_failed") -> list[Any]:
    _refused(response, 400, code)
    return [(error["field"], error["code"]) for error in response.json()["errors"]]


async def test_提交审核__提交新文章(
    writer: httpx.AsyncClient, app: FastAPI, db_session: AsyncSession
) -> None:
    post_id = await _draft(db_session)
    before = (await writer.get(f"{_POSTS}/{post_id}")).json()

    submitted = await _send(writer, "submit", post_id)
    read = (await writer.get(f"{_POSTS}/{post_id}")).json()
    listed = (await writer.get(_POSTS)).json()["items"]
    async with same_app_client(app, sub=None) as reader:
        public = await reader.get(f"{_PUBLIC}/hello")

    assert submitted.status_code == 200, submitted.text
    assert before["review"] is None
    # nothing else of the post moved, its version included
    assert submitted.json() == before | {"review": _pending()}
    assert read == submitted.json()
    assert [item["review"] for item in listed] == [_pending()]
    assert public.status_code == 404
    (row,) = await _rows(db_session)
    assert row.pop("submission_id").version == 4
    assert row == {
        "post_id": post_id,
        "user_id": WRITER,
        "state": "pending",
        "version": 3,
        "submitted_at": _NOW,
        "reason": None,
    }


async def test_提交审核__已发布文章的修改_读者仍看旧版(
    writer: httpx.AsyncClient, app: FastAPI, db_session: AsyncSession
) -> None:
    post_id = await _published(db_session, title="新标题")

    submitted = await _send(writer, "submit", post_id)
    async with same_app_client(app, sub=None) as reader:
        public = (await reader.get(f"{_PUBLIC}/hello")).json()

    assert submitted.status_code == 200, submitted.text
    assert submitted.json()["review"] == _pending()
    assert (submitted.json()["status"], public["title"]) == ("published", "标题")


async def test_提交审核__缺字段(writer: httpx.AsyncClient, db_session: AsyncSession) -> None:
    post_id = await _draft(db_session, summary=" ")

    response = await _send(writer, "submit", post_id)

    assert _field_errors(response) == [("summary", "required")]
    assert await _rows(db_session) == []


@pytest.mark.parametrize("taken", ["now", "before"])
async def test_提交审核__地址已被用过(
    writer: httpx.AsyncClient, db_session: AsyncSession, taken: str
) -> None:
    slug, old = ("hello", []) if taken == "now" else ("other", ["hello"])
    await make_post(db_session, slug, published_at=_T0, old_slugs=old)
    # the address is compared as publishing would write it
    post_id = await _draft(db_session, slug=" hello ")

    response = await _send(writer, "submit", post_id)

    assert _field_errors(response, "slug_taken") == [("slug", "slug_taken")]
    assert await _rows(db_session) == []


async def test_提交审核__没有修改与站长(
    writer: httpx.AsyncClient, owner: httpx.AsyncClient, db_session: AsyncSession
) -> None:
    unchanged = await _published(db_session)
    owners = await _draft(db_session, user_id=None, slug="owners")
    before = [
        (await writer.get(f"{_POSTS}/{unchanged}")).json(),
        (await owner.get(f"{_POSTS}/{owners}")).json(),
    ]

    _refused(await _send(writer, "submit", unchanged), 409, "nothing_to_review")
    _refused(await _send(owner, "submit", owners), 409, "owner_publishes")

    assert before == [
        (await writer.get(f"{_POSTS}/{unchanged}")).json(),
        (await owner.get(f"{_POSTS}/{owners}")).json(),
    ]
    assert await _rows(db_session) == []


async def test_提交审核__站长没写完的草稿也是同一个答复(
    owner: httpx.AsyncClient, db_session: AsyncSession
) -> None:
    body = f"![树](/media/{uuid.uuid4().hex}-20x10.png)"
    post_id = await _draft(db_session, user_id=None, title="", body_markdown=body)

    response = await _send(owner, "submit", post_id)

    _refused(response, 409, "owner_publishes")
    assert await _rows(db_session) == []


async def test_提交审核__没有修改的文章提到没有图片的编号也是没有修改(
    writer: httpx.AsyncClient, db_session: AsyncSession
) -> None:
    body = f"<!-- /media/{uuid.uuid4().hex} -->"
    post_id = await _published(db_session, body=body, body_markdown=body)

    response = await _send(writer, "submit", post_id)

    _refused(response, 409, "nothing_to_review")
    assert await _rows(db_session) == []


async def test_提交审核__下线后没有修改也能提交(
    writer: httpx.AsyncClient, db_session: AsyncSession
) -> None:
    post_id = await _published(db_session, status="unpublished")

    response = await _send(writer, "submit", post_id)

    assert response.status_code == 200, response.text
    assert response.json()["review"] == _pending()


@pytest.mark.parametrize("action", ["submit", "withdraw"])
async def test_提交审核__版本不是最新的不处理(
    writer: httpx.AsyncClient, db_session: AsyncSession, action: str
) -> None:
    post_id = await _draft(db_session)
    if action == "withdraw":
        await _send(writer, "submit", post_id)
    before = await _rows(db_session)

    response = await _send(writer, action, post_id, version=2)

    _refused(response, 409, "version_conflict")
    assert response.json()["current"]["version"] == 3
    assert await _rows(db_session) == before


async def test_提交审核__响应丢失后重发得到同一次提交(
    writer: httpx.AsyncClient, app: FastAPI, db_session: AsyncSession
) -> None:
    post_id = await _draft(db_session)
    first = await _send(writer, "submit", post_id)
    stored = await _rows(db_session)
    app.state.clock = lambda: _NOW + timedelta(hours=1)

    again = await _send(writer, "submit", post_id)

    assert (first.status_code, again.status_code) == (200, 200), again.text
    assert again.json() == first.json()
    assert await _rows(db_session) == stored


async def test_提交审核__撤回后再提交是新的一次(
    writer: httpx.AsyncClient, app: FastAPI, db_session: AsyncSession
) -> None:
    post_id = await _draft(db_session)
    await _send(writer, "submit", post_id)
    (first,) = await _rows(db_session)
    await _send(writer, "withdraw", post_id)
    later = _NOW + timedelta(hours=1)
    app.state.clock = lambda: later

    again = await _send(writer, "submit", post_id)

    assert again.json()["review"] == _pending(later)
    (second,) = await _rows(db_session)
    assert second["submission_id"] != first["submission_id"]


async def test_提交审核__退回后再提交清掉原因(
    writer: httpx.AsyncClient, db_session: AsyncSession
) -> None:
    post_id = await _draft(db_session)
    await _returned(db_session, post_id)
    (returned,) = await _rows(db_session)
    before = (await writer.get(f"{_POSTS}/{post_id}")).json()

    again = await _send(writer, "submit", post_id)

    assert (before["review"]["state"], before["review"]["reason"]) == ("returned", _REASON)
    assert again.status_code == 200, again.text
    assert again.json()["review"] == _pending()
    (row,) = await _rows(db_session)
    assert (row["state"], row["reason"], row["version"]) == ("pending", None, 3)
    assert row["submission_id"] != returned["submission_id"]


async def test_提交审核__每个动作的答复都带审核状态(
    writer: httpx.AsyncClient, db_session: AsyncSession
) -> None:
    post_id = await _published(db_session)
    await _returned(db_session, post_id)
    url = f"{_POSTS}/{post_id}"
    edited = {"slug": "hello", "title": "改过", "summary": "摘要", "bodyMarkdown": "正文"}

    answers = [
        await writer.post(_POSTS, json={"id": str(post_id)}),
        await writer.put(url, json={"version": 3, **edited}),
        await writer.put(url, json={"version": 3, **edited}),
        await _send(writer, "unpublish", post_id, 4),
        await writer.get(url),
    ]

    assert [answer.status_code for answer in answers] == [200] * 5
    assert [
        answer.json()["review"] and answer.json()["review"]["reason"] for answer in answers
    ] == [_REASON] * 5


async def test_提交审核__同时提交两次只有一次(
    writer: httpx.AsyncClient, db_session: AsyncSession
) -> None:
    post_id = await _draft(db_session)

    first, second = await overlapped(
        db_session,
        _send(writer, "submit", post_id),
        _send(writer, "submit", post_id),
        table="post_reviews",
    )

    assert (first.status_code, second.status_code) == (200, 200), second.text
    assert first.json() == second.json()
    assert len(await _rows(db_session)) == 1


# how a body can name an image so that the public address of that id would be served
_MENTIONS: dict[str, Callable[[str], str]] = {
    "普通": lambda name: f"![树](/media/{name})",
    "完整网址": lambda name: f"![树](https://blog.curryxu.com/media/{name})",
    "不带尺寸": lambda name: f"看 /media/{name[:32]} 这张",
    "HTML注释": lambda name: f"<!-- /media/{name} -->",
}


@pytest.mark.parametrize("mention", _MENTIONS.values(), ids=_MENTIONS)
async def test_提交的图片必须都在__先写编号后传图(
    writer: httpx.AsyncClient, db_session: AsyncSession, mention: Callable[[str], str]
) -> None:
    missing = await _draft(
        db_session, body_markdown=mention(f"{uuid.uuid4().hex}-20x10.png"), slug="a"
    )
    _, name = await _upload(writer)
    present = await _draft(db_session, body_markdown=mention(name), slug="b")

    refused = await _send(writer, "submit", missing)
    accepted = await _send(writer, "submit", present)

    assert _field_errors(refused) == [("bodyMarkdown", "missing_image")]
    # the same spelling passes once the image is there
    assert accepted.status_code == 200, accepted.text
    assert [row["post_id"] for row in await _rows(db_session)] == [present]


@pytest.mark.parametrize("mention", _MENTIONS.values(), ids=_MENTIONS)
@pytest.mark.parametrize("lacking", ["deleted", "another_writers"])
async def test_提交的图片必须都在__已删除的与别人的不算(
    writer: httpx.AsyncClient,
    app: FastAPI,
    db_session: AsyncSession,
    lacking: str,
    mention: Callable[[str], str],
) -> None:
    if lacking == "deleted":
        media_id, name = await _upload(writer)
        assert (await writer.post(f"{_MEDIA}/{media_id}/delete")).status_code == 204
    else:
        async with same_app_client(app, sub=WRITER_B) as other:
            _, name = await _upload(other)
    post_id = await _draft(db_session, body_markdown=mention(name))

    response = await _send(writer, "submit", post_id)

    assert _field_errors(response) == [("bodyMarkdown", "missing_image")]
    assert await _rows(db_session) == []


async def test_提交的图片必须都在__尺寸写错的也不行(
    writer: httpx.AsyncClient, db_session: AsyncSession
) -> None:
    media_id, _ = await _upload(writer)
    post_id = await _draft(db_session, body_markdown=f"![树](/media/{media_id.hex}-1x1.png)")

    response = await _send(writer, "submit", post_id)

    assert _field_errors(response) == [("bodyMarkdown", "missing_image")]


async def test_提交的图片必须都在__站长直接发布不受影响(
    owner: httpx.AsyncClient, db_session: AsyncSession
) -> None:
    body = f"<!-- https://blog.curryxu.com/media/{uuid.uuid4().hex} -->"
    post_id = await _draft(db_session, user_id=None, body_markdown=body)

    response = await _send(owner, "publish", post_id)

    assert response.status_code == 200, response.text


async def test_等待审核时不能改__撤回后修改(
    writer: httpx.AsyncClient, db_session: AsyncSession
) -> None:
    post_id = await _draft(db_session)
    before = (await writer.get(f"{_POSTS}/{post_id}")).json()
    await _send(writer, "submit", post_id)

    withdrawn = await _send(writer, "withdraw", post_id)
    left = await _rows(db_session)
    edited = {"slug": "hello", "title": "改过", "summary": "摘要", "bodyMarkdown": "正文"}
    saved = await writer.put(f"{_POSTS}/{post_id}", json={"version": 3, **edited})

    assert withdrawn.status_code == 200, withdrawn.text
    assert withdrawn.json() == before
    assert left == []
    assert (saved.status_code, saved.json()["title"]) == (200, "改过"), saved.text


async def test_等待审核时不能改__重复撤回(
    writer: httpx.AsyncClient, owner: httpx.AsyncClient, db_session: AsyncSession
) -> None:
    post_id = await _draft(db_session)
    owners = await _draft(db_session, user_id=None, slug="owners")
    await _send(writer, "submit", post_id)
    await _send(writer, "withdraw", post_id)

    _refused(await _send(writer, "withdraw", post_id), 409, "not_under_review")
    _refused(await _send(owner, "withdraw", owners), 409, "not_under_review")


async def test_等待审核时不能改__已退回的不能撤回且原因还在(
    writer: httpx.AsyncClient, db_session: AsyncSession
) -> None:
    post_id = await _draft(db_session)
    await _returned(db_session, post_id)
    before = await _rows(db_session)

    response = await _send(writer, "withdraw", post_id)

    _refused(response, 409, "not_under_review")
    assert await _rows(db_session) == before


def _submission_lines(capsys: pytest.CaptureFixture[str]) -> list[dict[str, Any]]:
    """The lines about a submission written since the last call, as the service prints them."""
    printed = capsys.readouterr().out.splitlines()
    return [json.loads(line) for line in printed if "review_submitted" in line]


async def test_提交留下一行记录__提交成功(
    capsys: pytest.CaptureFixture[str], postgres_url: str, db_session: AsyncSession
) -> None:
    post_id = await _draft(db_session)
    # create_app installs the real formatter, on the output that capsys reads
    async with admin_client(postgres_url, sub=WRITER, open_writing=True) as writer:
        submitted = await _send(writer, "submit", post_id)
        lines = _submission_lines(capsys)
        again = await _send(writer, "submit", post_id)
        lines_again = _submission_lines(capsys)
        withdrawn = await _send(writer, "withdraw", post_id)
        lines_withdrawn = _submission_lines(capsys)

    assert [r.status_code for r in (submitted, again, withdrawn)] == [200] * 3
    (line,) = lines
    assert set(line) == {"timestamp", "level", "logger", "message"}
    assert (line["level"], line["message"]) == ("INFO", "review_submitted")
    assert (lines_again, lines_withdrawn) == ([], [])


async def test_提交留下一行记录__提交失败(
    capsys: pytest.CaptureFixture[str], postgres_url: str, db_session: AsyncSession
) -> None:
    post_id = await _draft(db_session, title="")
    async with admin_client(postgres_url, sub=WRITER, open_writing=True) as writer:
        response = await _send(writer, "submit", post_id)

    assert _field_errors(response) == [("title", "required")]
    assert _submission_lines(capsys) == []


@asynccontextmanager
async def _commits_fail(session: AsyncSession) -> AsyncIterator[None]:
    """Let a review be written, and refuse it only when its transaction commits."""
    await session.execute(
        text(
            "CREATE FUNCTION refuse_commit() RETURNS trigger LANGUAGE plpgsql"
            " AS $$ BEGIN RAISE EXCEPTION 'refused at commit'; END $$"
        )
    )
    await session.execute(
        text(
            "CREATE CONSTRAINT TRIGGER refuse_commit AFTER INSERT ON post_reviews"
            " DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION refuse_commit()"
        )
    )
    await session.commit()
    try:
        yield
    finally:
        await session.rollback()
        await session.execute(text("DROP FUNCTION refuse_commit() CASCADE"))
        await session.commit()


async def test_提交留下一行记录__数据库没有提交成功时不记(
    capsys: pytest.CaptureFixture[str], postgres_url: str, db_session: AsyncSession
) -> None:
    post_id = await _draft(db_session)
    async with (
        admin_client(postgres_url, sub=WRITER, open_writing=True) as writer,
        _commits_fail(db_session),
    ):
        response = await _send(writer, "submit", post_id)

    printed = capsys.readouterr().out
    assert response.status_code == 500, response.text
    # the commit is what failed, not something before it
    assert "refused at commit" in printed
    assert "review_submitted" not in printed
    statement = select(func.count()).select_from(PostReview)
    assert (await db_session.scalars(statement)).one() == 0


def _pending_limit(response: httpx.Response) -> None:
    _refused(response, 409, "pending_limit")
    assert response.json()["message"] == "最多同时有 3 篇等待审核"
    assert response.json()["params"] == {"limit": 3}


def _submit_limit(response: httpx.Response, seconds: int) -> None:
    _refused(response, 429, "submit_limit")
    assert response.json()["params"] == {"limit": 10}
    assert response.json()["retryAfterSeconds"] == seconds
    assert response.headers["retry-after"] == str(seconds)


async def _submit_and_withdraw(client: httpx.AsyncClient, post_id: uuid.UUID, times: int) -> None:
    for _ in range(times):
        for action in ("submit", "withdraw"):
            response = await _send(client, action, post_id)
            assert response.status_code == 200, response.text


async def test_提交次数上限__第四篇(writer: httpx.AsyncClient, db_session: AsyncSession) -> None:
    *waiting, third, fourth = await _drafts(db_session, 4)
    for post_id in waiting:
        assert (await _send(writer, "submit", post_id)).status_code == 200
    before = (await writer.get(f"{_POSTS}/{fourth}")).json()

    accepted, refused = await overlapped(
        db_session,
        _send(writer, "submit", third),
        _send(writer, "submit", fourth),
        table="post_reviews",
    )

    assert accepted.status_code == 200, accepted.text
    _pending_limit(refused)
    assert {row["post_id"] for row in await _rows(db_session)} == {*waiting, third}
    assert (await writer.get(f"{_POSTS}/{fourth}")).json() == before

    # a place is free again once one of them is taken back
    assert (await _send(writer, "withdraw", third)).status_code == 200
    assert (await _send(writer, "submit", fourth)).status_code == 200


async def test_提交次数上限__被退回的和别人的不占位置(
    writer: httpx.AsyncClient, app: FastAPI, db_session: AsyncSession
) -> None:
    for post_id in await _drafts(db_session, 3):
        await _returned(db_session, post_id)
    theirs = await _draft(db_session, user_id=WRITER_B, slug="theirs")
    async with same_app_client(app, sub=WRITER_B) as other:
        assert (await _send(other, "submit", theirs)).status_code == 200
    mine = [await _draft(db_session, slug=f"mine-{n}") for n in range(3)]

    answers = [await _send(writer, "submit", post_id) for post_id in mine]
    quota = (await writer.get("/api/v1/admin/quota")).json()

    assert [answer.status_code for answer in answers] == [200] * 3
    assert (quota["pendingReviews"], quota["pendingReviewsLimit"]) == (3, 3)


async def test_提交次数上限__满了以后重发已提交的仍成功(
    writer: httpx.AsyncClient, db_session: AsyncSession
) -> None:
    first, *others = await _drafts(db_session, 3)
    await _submit_and_withdraw(writer, first, 7)
    answers = [await _send(writer, "submit", post_id) for post_id in (first, *others)]
    stored = await _rows(db_session)

    # three wait and ten were used: both limits are reached
    again = await _send(writer, "submit", first)

    assert [answer.status_code for answer in answers] == [200] * 3
    assert again.status_code == 200, again.text
    assert again.json() == answers[0].json()
    assert await _rows(db_session) == stored


async def test_提交次数上限__反复撤回再提交(
    writer: httpx.AsyncClient, app: FastAPI, db_session: AsyncSession
) -> None:
    post_id = await _draft(db_session)
    theirs = await _draft(db_session, user_id=WRITER_B, slug="theirs")
    await _submit_and_withdraw(writer, post_id, 10)
    app.state.clock = lambda: _NOW + timedelta(hours=1)

    refused = await _send(writer, "submit", post_id)
    stored = await _rows(db_session)
    async with same_app_client(app, sub=WRITER_B) as other:
        others = await _send(other, "submit", theirs)
    edited = {"slug": "hello", "title": "改过", "summary": "摘要", "bodyMarkdown": "正文"}
    saved = await writer.put(f"{_POSTS}/{post_id}", json={"version": 3, **edited})
    app.state.clock = lambda: _NOW + timedelta(days=1)
    next_day = await _send(writer, "submit", post_id, 4)

    _submit_limit(refused, 23 * 3600)
    assert stored == []
    assert others.status_code == 200, others.text
    assert (saved.status_code, saved.json()["review"]) == (200, None), saved.text
    assert next_day.status_code == 200, next_day.text


async def test_提交次数上限__因别的原因没成功的不计次数(
    writer: httpx.AsyncClient, db_session: AsyncSession
) -> None:
    unfinished = await _draft(db_session, summary="", slug="unfinished")
    *waiting, fourth = await _drafts(db_session, 4)
    for post_id in waiting:
        assert (await _send(writer, "submit", post_id)).status_code == 200
    for _ in range(5):
        _field_errors(await _send(writer, "submit", unfinished))
        _refused(await _send(writer, "submit", fourth, version=2), 409, "version_conflict")
        _pending_limit(await _send(writer, "submit", fourth))
    for post_id in waiting:
        assert (await _send(writer, "withdraw", post_id)).status_code == 200

    # three were used above
    await _submit_and_withdraw(writer, fourth, 7)

    _submit_limit(await _send(writer, "submit", fourth), 24 * 3600)


async def test_提交次数上限__保存失败不算一次(
    writer: httpx.AsyncClient, app: FastAPI, db_session: AsyncSession
) -> None:
    post_id = await _draft(db_session)
    async with _commits_fail(db_session):
        # the page sends it a second time by itself after a 500
        failed = [await _send(writer, "submit", post_id) for _ in range(2)]
    app.state.clock = lambda: _NOW + timedelta(hours=5)
    await _submit_and_withdraw(writer, post_id, 10)

    refused = await _send(writer, "submit", post_id)

    assert [response.status_code for response in failed] == [500, 500]
    # all ten were left, and the 24 hours are those of the first that was stored
    _submit_limit(refused, 24 * 3600)


async def test_提交次数上限__只剩一次时同时提交两篇(
    writer: httpx.AsyncClient, db_session: AsyncSession
) -> None:
    first, second = await _drafts(db_session, 2)
    await _submit_and_withdraw(writer, first, 9)

    answers = await overlapped(
        db_session,
        _send(writer, "submit", first),
        _send(writer, "submit", second),
        table="post_reviews",
    )

    assert [answer.status_code for answer in answers] == [200, 429]
    _submit_limit(answers[1], 24 * 3600)


@pytest.mark.parametrize("limit", ["pending_limit", "submit_limit"])
async def test_提交次数上限__被拒绝的不留痕迹且退回的原因还在(
    capsys: pytest.CaptureFixture[str], postgres_url: str, db_session: AsyncSession, limit: str
) -> None:
    post_id = await _draft(db_session)
    others = await _drafts(db_session, 3)
    async with admin_client(postgres_url, sub=WRITER, open_writing=True) as writer:
        if limit == "submit_limit":
            await _submit_and_withdraw(writer, post_id, 10)
        else:
            for other in others:
                assert (await _send(writer, "submit", other)).status_code == 200
        await _returned(db_session, post_id)
        stored = await _rows(db_session)
        before = (await writer.get(f"{_POSTS}/{post_id}")).json()
        _submission_lines(capsys)

        refused = await _send(writer, "submit", post_id)
        after = (await writer.get(f"{_POSTS}/{post_id}")).json()

    _refused(refused, 409 if limit == "pending_limit" else 429, limit)
    assert before["review"]["reason"] == _REASON
    assert after == before
    assert await _rows(db_session) == stored
    assert _submission_lines(capsys) == []


def test_提交次数上限__计数随其他账号计数一起清除(app: FastAPI) -> None:
    assert app.state.submit_rate in app.state.account_counters

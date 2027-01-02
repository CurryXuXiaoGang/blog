"""The site owner reads what waits for review; to anyone else the addresses do not exist."""

from __future__ import annotations

import uuid
from datetime import UTC, datetime, timedelta
from typing import Any

import httpx
import pytest
from fastapi import FastAPI
from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.content.models import Post, PostWorkingCopy
from app.content.review.models import PostReview
from app.core.readers.models import DeletedAccount
from tests.integration.admin_client import (
    AUTHOR,
    SITE,
    STRANGER,
    WRITER,
    WRITER_B,
    same_app_client,
    seen_of,
    token,
)
from tests.integration.posts_factory import make_profile
from tests.integration.test_admin_access import (
    _admin_operations,
    _assert_refused,
    _review_operations,
)
from tests.integration.test_media_serving import _DATA, _upload
from tests.integration.test_review_submit import (
    _draft,
    _published,
    _returned,
    _rows,
    _send,
    _writers,
    app,
    owner,
    writer,
)

__all__ = ["_writers", "app", "owner", "writer"]  # fixtures

_POSTS = "/api/v1/admin/posts"
_MEDIA = "/api/v1/admin/media"
_REVIEWS = "/api/v1/admin/reviews"
_MISSING = "/api/v1/admin/no-such"
_NOW = datetime(2030, 1, 1, 15, 0, tzinfo=UTC)  # the app's clock
_OVERSIZED = b" " * (1024 * 1024 + 1)
_EMPTY = {"items": [], "page": 1, "pageSize": 10, "total": 0}


async def _submit(client: httpx.AsyncClient, session: AsyncSession, post_id: uuid.UUID) -> str:
    """Hand the post in; the id of the submission."""
    response = await _send(client, "submit", post_id)
    assert response.status_code == 200, response.text
    (row,) = [row for row in await _rows(session) if row["post_id"] == post_id]
    return str(row["submission_id"])


async def _with_image(client: httpx.AsyncClient, session: AsyncSession) -> tuple[uuid.UUID, str]:
    """A draft whose text shows an image of the writer's: its id, and the image's."""
    image, name = await _upload(client)
    post_id = await _draft(session, body_markdown=f"正文 ![树](/media/{name})")
    return post_id, str(image)


def _wire(response: httpx.Response) -> tuple[int, bytes, list[tuple[str, str]]]:
    """All that a caller can tell a response by."""
    return response.status_code, response.content, response.headers.multi_items()


def _caller(app: FastAPI, cookie: str | None) -> httpx.AsyncClient:
    headers = {} if cookie is None else {"Cookie": f"cx_access={cookie}"}
    transport = httpx.ASGITransport(app=app, raise_app_exceptions=False)
    return httpx.AsyncClient(transport=transport, base_url="http://test", headers=headers)


async def test_待审核列表__列出两种提交(
    writer: httpx.AsyncClient, owner: httpx.AsyncClient, app: FastAPI, db_session: AsyncSession
) -> None:
    await make_profile(db_session, "jia", "甲", user_id=WRITER)
    await make_profile(db_session, "curry", "站长", user_id=None)
    edited = await _published(db_session, title=" 改过的 ")
    new = await _draft(db_session, slug="new", title="新写的")
    await _draft(db_session, slug="kept", title="没提交的")
    await _returned(db_session, await _draft(db_session, slug="back", title="被退回的"))
    app.state.clock = lambda: _NOW + timedelta(hours=1)
    second = await _submit(writer, db_session, new)
    app.state.clock = lambda: _NOW
    first = await _submit(writer, db_session, edited)

    response = await owner.get(_REVIEWS)

    assert response.status_code == 200, response.text
    assert response.json() == {
        "items": [
            {
                "submissionId": first,
                "title": "改过的",
                "penName": "甲",
                "submittedAt": "2030-01-01T15:00:00Z",
                "isUpdate": True,
            },
            {
                "submissionId": second,
                "title": "新写的",
                "penName": "甲",
                "submittedAt": "2030-01-01T16:00:00Z",
                "isUpdate": False,
            },
        ],
        "page": 1,
        "pageSize": 10,
        "total": 2,
    }
    assert WRITER not in response.text


async def test_待审核列表__没有待审核(owner: httpx.AsyncClient) -> None:
    response = await owner.get(_REVIEWS)

    assert (response.status_code, response.json()) == (200, _EMPTY)


async def test_待审核列表__没有作者资料时笔名为空(
    writer: httpx.AsyncClient, owner: httpx.AsyncClient, db_session: AsyncSession
) -> None:
    # the owner's profile has no account either, and must not stand in for the missing one
    await make_profile(db_session, "curry", "站长", user_id=None)
    submission = await _submit(writer, db_session, await _draft(db_session))

    listed = (await owner.get(_REVIEWS)).json()["items"]
    read = (await owner.get(f"{_REVIEWS}/{submission}")).json()

    assert [item["penName"] for item in listed] == [None]
    assert read["penName"] is None


async def test_待审核列表__分页与同一时刻的次序(
    writer: httpx.AsyncClient, owner: httpx.AsyncClient, db_session: AsyncSession
) -> None:
    submissions = [
        await _submit(writer, db_session, await _draft(db_session, slug=f"post-{n}"))
        for n in range(3)
    ]

    pages = [
        (await owner.get(_REVIEWS, params={"page": page, "page_size": 2})).json()
        for page in (1, 2, 3, 10**30)
    ]
    invalid = await owner.get(_REVIEWS, params={"page": 0})

    shown = [[item["submissionId"] for item in page["items"]] for page in pages]
    ordered = sorted(submissions)
    assert shown == [ordered[:2], ordered[2:], [], []]
    assert [page["total"] for page in pages] == [3, 3, 3, 3]
    _assert_refused(invalid, 400, "validation_failed")


async def test_查看提交的那一版__新文章(
    writer: httpx.AsyncClient, owner: httpx.AsyncClient, db_session: AsyncSession
) -> None:
    await make_profile(db_session, "jia", "甲", user_id=WRITER)
    shown, shown_name = await _upload(writer)
    hidden, _ = await _upload(writer)
    await _upload(writer)  # not mentioned
    body = (
        f" <!-- https://blog.curryxu.com/media/{hidden.hex} -->\n"
        f"![树](/media/{shown_name}) ![树](/media/{shown_name})\n" + "字" * 401
    )
    post_id = await _draft(
        db_session,
        slug=" hello ",
        title=" 标题 ",
        summary=" 摘要 ",
        tags=[" Rust ", "rust", "  ", "两  个"],
        language="en",
        body_markdown=body,
    )
    submission = await _submit(writer, db_session, post_id)

    response = await owner.get(f"{_REVIEWS}/{submission}")

    assert response.status_code == 200, response.text
    assert response.json() == {
        "submissionId": submission,
        "title": "标题",
        "penName": "甲",
        "submittedAt": "2030-01-01T15:00:00Z",
        "isUpdate": False,
        "summary": "摘要",
        "slug": "hello",
        "tags": ["Rust", "两 个"],
        "language": "en",
        "bodyMarkdown": body,
        "readingMinutes": 2,
        "images": [
            {"id": str(image), "path": f"{_REVIEWS}/{submission}/images/{image}"}
            for image in (hidden, shown)
        ],
        "publicUrl": None,
        "profile": {
            "handle": "jia",
            "name": "甲",
            "bio": "",
            "current": None,
            "seen": seen_of("jia", "甲"),
            "changed": True,
            "first": True,
            "mixedScripts": False,
            "uncommonLetters": False,
        },
        "changed": [],
    }
    assert WRITER not in response.text
    for image in response.json()["images"]:
        assert (await owner.get(image["path"])).content == _DATA


@pytest.mark.parametrize(
    ("status", "url"),
    [("published", f"{SITE}/posts/hello/"), ("unpublished", None)],
)
async def test_查看提交的那一版__公开过的文章(
    writer: httpx.AsyncClient,
    owner: httpx.AsyncClient,
    db_session: AsyncSession,
    status: str,
    url: str | None,
) -> None:
    post_id = await _published(db_session, status=status, slug="moved", title="新标题")
    submission = await _submit(writer, db_session, post_id)

    read = (await owner.get(f"{_REVIEWS}/{submission}")).json()

    # the address readers use now, next to the one asked for
    assert (read["publicUrl"], read["slug"], read["title"]) == (url, "moved", "新标题")
    assert read["isUpdate"] is True


async def test_查看提交的那一版__读取图片(
    writer: httpx.AsyncClient, owner: httpx.AsyncClient, app: FastAPI, db_session: AsyncSession
) -> None:
    post_id, used = await _with_image(writer, db_session)
    gone, gone_name = await _upload(writer)
    unused, _ = await _upload(writer)
    owners, _ = await _upload(owner)
    async with same_app_client(app, sub=WRITER_B) as other:
        others, _ = await _upload(other)
    await db_session.execute(
        update(PostWorkingCopy).values(
            body_markdown=PostWorkingCopy.body_markdown + f" ![树](/media/{gone_name})"
        )
    )
    await db_session.commit()
    submission = await _submit(writer, db_session, post_id)
    assert (await writer.post(f"{_MEDIA}/{gone}/delete")).status_code == 204
    # submitting refuses such a text, so it is put there by hand
    await db_session.execute(
        update(PostWorkingCopy).values(
            body_markdown=PostWorkingCopy.body_markdown
            + f" /media/{others.hex} /media/{owners.hex}"
        )
    )
    await db_session.commit()
    images = f"{_REVIEWS}/{submission}/images"

    shown = await owner.get(f"{images}/{used}")
    none = await owner.get(f"{images}/{uuid.uuid4()}")
    refused = [await owner.get(f"{images}/{image}") for image in (unused, gone, others, owners)]
    listed = (await owner.get(f"{_REVIEWS}/{submission}")).json()["images"]

    assert (shown.status_code, shown.content) == (200, _DATA)
    assert shown.headers["content-type"] == "image/png"
    assert shown.headers["x-content-type-options"] == "nosniff"
    assert shown.headers["cross-origin-resource-policy"] == "same-origin"
    assert shown.headers["cache-control"] == "private, no-store"
    _assert_refused(none, 404, "not_found")
    assert [_wire(response) for response in refused] == [_wire(none)] * 4
    assert [image["id"] for image in listed] == [used]


async def _nothing_left(
    owner: httpx.AsyncClient, submission: str, image: str
) -> list[httpx.Response]:
    """Asserts that the submission is found nowhere; the answers of list, detail and image."""
    listed = await owner.get(_REVIEWS)
    read = await owner.get(f"{_REVIEWS}/{submission}")
    shown = await owner.get(f"{_REVIEWS}/{submission}/images/{image}")
    assert (listed.status_code, listed.json()) == (200, _EMPTY)
    _assert_refused(read, 404, "review_gone")
    _assert_refused(shown, 404, "review_gone")
    return [listed, read, shown]


@pytest.mark.parametrize("action", ["withdraw", "unpublish"])
async def test_查看提交的那一版__撤回后读取(
    writer: httpx.AsyncClient, owner: httpx.AsyncClient, db_session: AsyncSession, action: str
) -> None:
    image, name = await _upload(writer)
    post_id = await _published(db_session, body_markdown=f"![树](/media/{name})")
    submission = await _submit(writer, db_session, post_id)

    assert (await _send(writer, action, post_id)).status_code == 200

    await _nothing_left(owner, submission, str(image))


@pytest.mark.parametrize(
    "change",
    [{"version": 4}, {"user_id": WRITER_B}, {"user_id": None}, {"deleted_at": _NOW}],
    ids=["版本变了", "换了作者", "归了站长", "已删除"],
)
async def test_查看提交的那一版__不是提交时的工作稿就读不到(
    writer: httpx.AsyncClient,
    owner: httpx.AsyncClient,
    db_session: AsyncSession,
    change: dict[str, Any],
) -> None:
    post_id, image = await _with_image(writer, db_session)
    submission = await _submit(writer, db_session, post_id)
    assert (await owner.get(f"{_REVIEWS}/{submission}")).status_code == 200

    await db_session.execute(update(PostWorkingCopy).values(**change))
    await db_session.commit()

    await _nothing_left(owner, submission, image)


async def test_查看提交的那一版__退回后接着改(
    writer: httpx.AsyncClient, owner: httpx.AsyncClient, db_session: AsyncSession
) -> None:
    post_id, image = await _with_image(writer, db_session)
    submission = await _submit(writer, db_session, post_id)
    await db_session.execute(update(PostReview).values(state="returned", reason="请注明出处"))
    await db_session.commit()

    before = await _nothing_left(owner, submission, image)
    copy = (await writer.get(f"{_POSTS}/{post_id}")).json()
    edited = {name: copy[name] for name in ("slug", "title", "summary", "version")}
    edited["bodyMarkdown"] = copy["bodyMarkdown"] + "\n\n新写的一段"
    saved = await writer.put(f"{_POSTS}/{post_id}", json=edited)
    after = await _nothing_left(owner, submission, image)

    assert saved.status_code == 200, saved.text
    assert [_wire(response) for response in after] == [_wire(response) for response in before]
    assert all("新写的一段" not in response.text for response in after)


async def test_查看提交的那一版__没有的编号和不合格式的编号(owner: httpx.AsyncClient) -> None:
    unknown = await owner.get(f"{_REVIEWS}/{uuid.uuid4()}")
    malformed = await owner.get(f"{_REVIEWS}/hello")

    _assert_refused(unknown, 404, "review_gone")
    _assert_refused(malformed, 400, "validation_failed")


async def test_审核接口只对站长开放__各种身份(
    writer: httpx.AsyncClient, app: FastAPI, db_session: AsyncSession
) -> None:
    post_id, image = await _with_image(writer, db_session)
    submission = await _submit(writer, db_session, post_id)
    db_session.add(DeletedAccount(user_id=WRITER_B))
    await db_session.commit()
    before = await _rows(db_session)
    operations = _review_operations(_admin_operations(app))
    assert len(operations) >= 3
    # the submission there is, one there is not, and an id that is none
    wanted = [
        (method, path.format(submission_id=one, media_id=image, post_id=one))
        for method, path in sorted(operations)
        for one in (submission, uuid.uuid4(), "not-an-id")
    ]

    for cookie, status, code in [
        (None, 401, "unauthenticated"),
        (token(mfa=False, sub=AUTHOR), 403, "mfa_required"),
    ]:
        async with _caller(app, cookie) as client:
            for method, url in wanted:
                _assert_refused(await client.request(method, url), status, code)

    # the writer with and without the second factor, an account that never wrote, a deleted one
    for cookie in (
        token(sub=WRITER),
        token(mfa=False, sub=WRITER),
        token(sub=STRANGER),
        token(sub=WRITER_B),
        token(sub="账号-non-ascii"),
    ):
        async with _caller(app, cookie) as client:
            for method, url in wanted:
                refused = await client.request(method, url, content=b"{")
                missing = await client.request(method, _MISSING, content=b"{")
                assert refused.status_code == 404
                assert _wire(refused) == _wire(missing), (method, url)
                # a slash at the end or a body too large to be read tells no more
                slashed = await client.request(method, f"{url}/")
                assert slashed.status_code == 404
                assert _wire(slashed) == _wire(await client.request(method, f"{_MISSING}/"))
                oversized = await client.request(method, url, content=_OVERSIZED)
                assert oversized.status_code == 413
                assert _wire(oversized) == _wire(
                    await client.request(method, _MISSING, content=_OVERSIZED)
                )

    assert await _rows(db_session) == before


@pytest.mark.parametrize("sub", [None, WRITER, AUTHOR], ids=["未登录", "作者", "站长"])
async def test_审核接口只对站长开放__别的请求方法也像没有这个地址(
    writer: httpx.AsyncClient, app: FastAPI, sub: str | None
) -> None:
    served = _review_operations(_admin_operations(app))
    assert served
    others = [
        (
            method,
            path.format(submission_id=uuid.uuid4(), media_id=uuid.uuid4(), post_id=uuid.uuid4()),
        )
        for path in {path for _, path in served}
        for method in ("GET", "HEAD", "OPTIONS", "POST", "PUT", "PATCH", "DELETE")
        if (method, path) not in served
    ]

    async with same_app_client(app, sub=sub) as client:
        for method, url in others:
            refused = await client.request(method, url)
            assert refused.status_code == 404
            # a 405 would name the methods there are
            assert _wire(refused) == _wire(await client.request(method, _MISSING)), (method, url)


@pytest.mark.parametrize(
    ("name", "mixed"),
    [("\u041caria", True), ("Curry\u7684\u732b", False)],
    ids=["加西里尔", "中文加英文"],
)
async def test_提示混用字母的笔名__审核详情原样给出笔名(
    writer: httpx.AsyncClient,
    owner: httpx.AsyncClient,
    db_session: AsyncSession,
    name: str,
    mixed: bool,
) -> None:
    await make_profile(db_session, "jia", name, user_id=WRITER)
    submission = await _submit(writer, db_session, await _draft(db_session))

    response = await owner.get(f"{_REVIEWS}/{submission}")

    profile = response.json()["profile"]
    assert (profile["name"], profile["mixedScripts"]) == (name, mixed)
    assert WRITER not in response.text


async def test_提示少见文字的笔名__审核详情(
    writer: httpx.AsyncClient, owner: httpx.AsyncClient, db_session: AsyncSession
) -> None:
    lisu = "\ua4da\ua4f4\ua4e3\ua4e3\ua4ec"
    await make_profile(db_session, "jia", lisu, user_id=WRITER)
    submission = await _submit(writer, db_session, await _draft(db_session))

    profile = (await owner.get(f"{_REVIEWS}/{submission}")).json()["profile"]

    assert (profile["name"], profile["mixedScripts"], profile["uncommonLetters"]) == (
        lisu,
        False,
        True,
    )


async def _changed(
    writer: httpx.AsyncClient, owner: httpx.AsyncClient, session: AsyncSession, post_id: uuid.UUID
) -> list[str]:
    submission = await _submit(writer, session, post_id)
    response = await owner.get(f"{_REVIEWS}/{submission}")
    assert response.status_code == 200, response.text
    changed: list[str] = response.json()["changed"]
    return changed


@pytest.mark.parametrize(
    ("edits", "changed"),
    [
        ({"title": "改过"}, ["title"]),
        ({"summary": "改过"}, ["summary"]),
        ({"slug": "moved"}, ["slug"]),
        ({"tags": ["新"]}, ["tags"]),
        ({"language": "en"}, ["language"]),
        ({"body_markdown": "改过"}, ["bodyMarkdown"]),
        (
            {
                "body_markdown": "改过",
                "language": "en",
                "tags": ["新"],
                "slug": "moved",
                "summary": "改过",
                "title": "改过",
            },
            ["title", "summary", "slug", "tags", "language", "bodyMarkdown"],
        ),
        # outer space is not published, so it is no change
        ({"title": " 标题 ", "slug": " hello ", "summary": "改过"}, ["summary"]),
    ],
    ids=["标题", "摘要", "地址", "标签", "语言", "正文", "全部", "首尾空格"],
)
async def test_审核页__变化项(
    writer: httpx.AsyncClient,
    owner: httpx.AsyncClient,
    db_session: AsyncSession,
    edits: dict[str, Any],
    changed: list[str],
) -> None:
    post_id = await _published(db_session, **edits)

    assert await _changed(writer, owner, db_session, post_id) == changed


@pytest.mark.parametrize(
    ("edits", "changed"),
    [
        ({"title": " 标题 ", "slug": " hello ", "summary": " 摘要 "}, []),
        ({"tags": ["RUST"]}, ["tags"]),
        ({"body_markdown": " 正文 "}, ["bodyMarkdown"]),
    ],
    ids=["短字段首尾空格", "标签只换大小写", "正文首尾空格"],
)
async def test_审核页__变化项_和通过后读者看到的一致(
    writer: httpx.AsyncClient,
    owner: httpx.AsyncClient,
    db_session: AsyncSession,
    edits: dict[str, Any],
    changed: list[str],
) -> None:
    await make_profile(db_session, "jia", "甲", user_id=WRITER)
    # taken down: one that is public and differs only in outer space cannot be submitted at all
    post_id = await _published(db_session, status="unpublished", tags=["Rust"])
    await db_session.execute(update(Post).where(Post.id == post_id).values(tags=["Rust"]))
    await db_session.execute(
        update(PostWorkingCopy).where(PostWorkingCopy.id == post_id).values(**edits)
    )
    await db_session.commit()
    stored = select(Post.title, Post.summary, Post.body_markdown, Post.tags, Post.language)
    stored = stored.where(Post.id == post_id)
    before = (await db_session.execute(stored)).mappings().one()
    await make_profile(db_session, "jia", "甲", user_id=WRITER)  # or nothing can be approved
    submission = await _submit(writer, db_session, post_id)

    told = (await owner.get(f"{_REVIEWS}/{submission}")).json()["changed"]
    seen = (await owner.get(f"{_REVIEWS}/{submission}")).json()["profile"]["seen"]
    approved = await owner.post(f"{_REVIEWS}/{submission}/approve", json={"profileSeen": seen})

    assert approved.status_code == 200, approved.text
    after = (await db_session.execute(stored)).mappings().one()
    assert told == changed
    assert [name for name in after if after[name] != before[name]] == [
        "body_markdown" if name == "bodyMarkdown" else name for name in changed
    ]
    assert (await owner.get("/api/v1/posts/hello")).status_code == 200


async def test_审核页__变化项_公开着的只多了空格交不上来(
    writer: httpx.AsyncClient, db_session: AsyncSession
) -> None:
    post_id = await _published(db_session, title=" 标题 ")

    refused = await _send(writer, "submit", post_id, 3)

    _assert_refused(refused, 409, "nothing_to_review")


async def test_审核页__变化项_新文章是空的(
    writer: httpx.AsyncClient, owner: httpx.AsyncClient, db_session: AsyncSession
) -> None:
    assert await _changed(writer, owner, db_session, await _draft(db_session)) == []


@pytest.mark.parametrize(
    ("edits", "changed"),
    [({}, []), ({"title": "改过", "body_markdown": "改过"}, ["title", "bodyMarkdown"])],
    ids=["没改", "改了标题和正文"],
)
async def test_审核页__变化项_下线的照样比(
    writer: httpx.AsyncClient,
    owner: httpx.AsyncClient,
    db_session: AsyncSession,
    edits: dict[str, Any],
    changed: list[str],
) -> None:
    post_id = await _published(db_session, status="unpublished", **edits)

    assert await _changed(writer, owner, db_session, post_id) == changed

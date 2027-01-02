"""What the site owner has not approved is nowhere in public, and an image id keeps its image.

Every answer of the blog that a reader can get is asked for while a post waits, after it was sent
back and once it is approved. Each part of the post has its own word to look for.
"""

from __future__ import annotations

import itertools
import json
import re
import uuid
from collections.abc import AsyncIterator, Iterator, Mapping, Sequence
from dataclasses import dataclass, field
from datetime import UTC, datetime, timedelta
from typing import Any, NamedTuple
from zoneinfo import ZoneInfo

import httpx
import pytest
from fastapi import FastAPI
from fastapi.routing import iter_route_contexts
from moto import mock_aws
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.content.authors.models import AuthorProfile
from app.content.follows.models import AuthorFollow
from tests.auth_keys import sign
from tests.image_samples import jpeg, png
from tests.integration.admin_client import (
    AUTHOR,
    KEY,
    SITE,
    WRITER,
    WRITER_B,
    add_writer,
    admin_client,
    build_app,
    same_app_client,
)
from tests.integration.posts_factory import make_post, make_profile
from tests.integration.reader_client import OTHER_READER, READER, reader_token
from tests.integration.test_media_serving import BUCKET, ENDPOINT

_POSTS = "/api/v1/admin/posts"
_MEDIA = "/api/v1/admin/media"
_REVIEWS = "/api/v1/admin/reviews"
_NOW = datetime(2030, 1, 1, 2, 0, tzinfo=UTC)
_HANDLE = "jia"
_REASON = "请注明出处"
_OLDER, _NEWER = "older-post", "newer-post"  # the site owner's, published around the writer's
_OWNERS_MONTHS = {"2020-06": 1, "2099-06": 1}
_SUBJECT = "阳台番茄的修剪、浇水与施肥"  # makes the posts alike enough to be related

# The table of public outlets in the design of add-post-review, and where each is served. What is
# not in a path of its own: a former address, the page head and the structured data are all made
# from the answer of 文章页.
_OUTLETS: dict[str, set[str]] = {
    "首页": {"GET /api/v1/posts"},
    "最热": {"GET /api/v1/posts"},
    "排行榜": {"GET /api/v1/posts"},
    "标签页": {"GET /api/v1/posts"},
    "按月归档": {"GET /api/v1/posts"},
    "按作者": {"GET /api/v1/posts"},
    "标签数": {"GET /api/v1/tags"},
    "月份数": {"GET /api/v1/months"},
    "文章页": {"GET /api/v1/posts/{slug}"},
    "阅读量": {"GET /api/v1/posts/{slug}/stats", "POST /api/v1/posts/{slug}/views"},
    "上一篇": {"GET /api/v1/posts/{slug}"},
    "下一篇": {"GET /api/v1/posts/{slug}"},
    "搜索": {"GET /api/v1/search"},
    "相关文章": {"GET /api/v1/posts/{slug}/related"},
    "站点地图": {"GET /api/v1/sitemap.xml", "HEAD /api/v1/sitemap.xml"},
    "订阅源": {"GET /api/v1/feed.xml", "HEAD /api/v1/feed.xml"},
    "作者列表": {"GET /api/v1/authors"},
    "作者主页与篇数": {"GET /api/v1/authors/{handle}"},
    "点赞数": {"GET /api/v1/posts/{slug}/likes"},
    "点赞与收藏": {
        "GET /api/v1/me/posts/{slug}",
        "POST /api/v1/me/reactions",
    },
    "收藏列表": {"GET /api/v1/me/favorites"},
    "读者的数据导出": {"GET /api/v1/me/export"},
    "下线文章上的记录": {"GET /api/v1/me/offline-reactions"},
    "喜欢": {"GET /api/v1/me/follows/posts"},
    "关注的人": {"GET /api/v1/me/follows"},
    "图片地址": {"GET /api/v1/media/{name}"},
}
# Served to anybody too, but they tell nothing of any post.
_NO_OUTLET = {
    "GET /healthz",
    "GET /readyz",
    "POST /api/v1/internal/account-events",
    "DELETE /api/v1/me/data",
    # answered without looking at any post: 204 whether or not there was a record
    "POST /api/v1/me/offline-reactions/cancel",
    # they say where the reader stands with an author, and show nothing of any post
    "PUT /api/v1/me/follows",
    "POST /api/v1/me/follows/state",
    # only the version of the guidelines, and the caller's own profile
    "GET /api/v1/open-writing",
    "POST /api/v1/me/writing",
    *(
        f"{method} {path}"
        for method in ("GET", "HEAD")
        for path in ("/openapi.json", "/docs", "/docs/oauth2-redirect", "/redoc")
    ),
}

# Not public: the site owner's console asks these with a token of the login service (owner-stats).
# They show numbers and titles of posts though, so they are looked at by a test of their own.
_CONSOLE = {
    "GET /api/v1/internal/owner/overview",
    "POST /api/v1/internal/owner/users",
    "POST /api/v1/internal/owner/user",
    "GET /api/v1/internal/owner/todo",
}

# The parts of a public post that each outlet shows; the outlets left out show numbers only.
_SHOWN = {
    "首页": {"title", "summary", "address", "tag", "image"},
    # the reader asking follows the writer
    "喜欢": {"title", "summary", "address", "tag", "image"},
    "最热": {"title", "summary", "address", "tag", "image"},
    "排行榜": {"title", "summary", "address", "tag", "image"},
    "标签页": {"title", "summary", "address", "tag", "image"},
    "按月归档": {"title", "summary", "address", "tag", "image"},
    "按作者": {"title", "summary", "address", "tag", "image"},
    "标签数": {"tag"},
    "文章页": {"title", "summary", "body", "tag", "address", "image"},
    "上一篇": {"title", "address"},
    "下一篇": {"title", "address"},
    "搜索": {"title", "summary", "body", "address"},
    "相关文章": {"title", "address"},
    "站点地图": {"address"},
    "订阅源": {"title", "summary", "address"},
    "收藏列表": {"title", "address"},
    "读者的数据导出": {"title", "address"},
    "图片地址": {"image"},
}


def _month_of(at: datetime) -> str:
    return at.astimezone(ZoneInfo("Asia/Shanghai")).strftime("%Y-%m")


def _thumbnail(name: str) -> str:
    """The address of the small picture of the image at `name`."""
    return f"{name[:32]}-thumb.jpg"


class _Ask(NamedTuple):
    outlet: str
    operation: str  # the method and the path as registered
    value: str = ""  # what fills the path's parameter
    query: Mapping[str, str] = {}
    body: Mapping[str, object] | None = None


def _asks(
    *,
    slugs: Sequence[str],
    tags: Sequence[str],
    month: str,
    handle: str,
    queries: Sequence[str],
    image_names: Sequence[str],
) -> list[_Ask]:
    posts, post = "GET /api/v1/posts", "GET /api/v1/posts/{slug}"
    related = f"{post}/related"
    return [
        _Ask("首页", posts),
        *(_Ask("首页", posts, query={"language": language}) for language in ("zh", "en")),
        _Ask("最热", posts, query={"sort": "likes"}),
        *(_Ask("标签页", posts, query={"tag": tag}) for tag in tags),
        _Ask("按月归档", posts, query={"month": month}),
        _Ask("按作者", posts, query={"author": handle}),
        _Ask("标签数", "GET /api/v1/tags"),
        *(_Ask("标签数", "GET /api/v1/tags", query={"name": tag}) for tag in tags),
        _Ask("月份数", "GET /api/v1/months"),
        _Ask("上一篇", post, _NEWER),
        _Ask("下一篇", post, _OLDER),
        *(_Ask("搜索", "GET /api/v1/search", query={"q": query}) for query in queries),
        *(_Ask("相关文章", related, slug) for slug in (_OLDER, *slugs)),
        *(_Ask("站点地图", f"{method} /api/v1/sitemap.xml") for method in ("GET", "HEAD")),
        *(_Ask("订阅源", f"{method} /api/v1/feed.xml") for method in ("GET", "HEAD")),
        _Ask("作者列表", "GET /api/v1/authors"),
        _Ask("作者主页与篇数", "GET /api/v1/authors/{handle}", handle),
        *(
            _Ask("图片地址", "GET /api/v1/media/{name}", asked)
            for name in image_names
            for asked in (name, _thumbnail(name))
        ),
        *(
            _Ask(outlet, operation, slug)
            for slug in slugs
            for outlet, operation in (
                ("文章页", post),
                # counted first, so that the number is the same however often this is asked
                ("阅读量", "POST /api/v1/posts/{slug}/views"),
                ("阅读量", f"{post}/stats"),
                ("点赞数", f"{post}/likes"),
                ("点赞与收藏", "GET /api/v1/me/posts/{slug}"),
            )
        ),
        *(
            _Ask(
                "点赞与收藏",
                "POST /api/v1/me/reactions",
                body={"slug": slug, "kind": kind, "on": on},
            )
            for slug in slugs
            for kind in ("like", "favorite")
            for on in (True, False)
        ),
        _Ask("收藏列表", "GET /api/v1/me/favorites"),
        _Ask("读者的数据导出", "GET /api/v1/me/export"),
        _Ask("下线文章上的记录", "GET /api/v1/me/offline-reactions"),
        _Ask("喜欢", "GET /api/v1/me/follows/posts"),
        _Ask("关注的人", "GET /api/v1/me/follows"),
        # after the reads above are counted: it lists only what has been read
        _Ask("排行榜", posts, query={"sort": "views"}),
    ]


def _cookie(operation: str) -> str:
    """Nobody is signed in where no login is needed. Likes and favorites are added and removed by
    another reader, so that those of the reader asking stay."""
    if " /api/v1/me/" not in operation:
        return ""
    sub = READER if operation.startswith("GET ") else OTHER_READER
    return f"cx_access={reader_token(sub)}"


async def public_answers(
    client: httpx.AsyncClient,
    *,
    slugs: Sequence[str],
    tags: Sequence[str],
    month: str,
    handle: str,
    queries: Sequence[str],
    image_names: Sequence[str],
) -> dict[str, tuple[int, bytes]]:
    """Status and every byte, headers included, of each outlet's answers. A key is the outlet,
    the method, the address asked for and the body sent."""
    answers = {}
    asks = _asks(
        slugs=slugs,
        tags=tags,
        month=month,
        handle=handle,
        queries=queries,
        image_names=image_names,
    )
    for ask in asks:
        method, route = ask.operation.split(" ")
        url = httpx.URL(re.sub(r"\{\w+\}", ask.value, route), params=ask.query)
        response = await client.request(
            method, url, json=ask.body, headers={"Cookie": _cookie(ask.operation)}
        )
        assert response.status_code < 500 and response.status_code != 429, (ask, response.text)
        head = b"".join(b"%s: %s\r\n" % header for header in response.headers.raw)
        sent = f" {json.dumps(ask.body)}" if ask.body else ""
        answers[f"{ask.outlet} {method} {url}{sent}"] = (
            response.status_code,
            head + b"\r\n" + response.content,
        )
    # none has taken the place of another
    assert len(answers) == len(asks)
    return answers


@dataclass(frozen=True)
class _Version:
    """One text of the post, every part with a word found nowhere else."""

    word: str
    language: str
    image: str  # its name in the public address

    @property
    def slug(self) -> str:
        return f"{self.word}-address"

    @property
    def tag(self) -> str:
        return f"{self.word}tag"

    @property
    def marks(self) -> dict[str, str]:
        written = {part: f"{self.word}{part}" for part in ("title", "summary", "body")}
        return written | {"tag": self.tag, "address": self.slug, "image": self.image[:32]}

    @property
    def content(self) -> dict[str, Any]:
        return {
            "slug": self.slug,
            "title": f"{self.word}title {_SUBJECT}",
            "summary": f"{self.word}summary {_SUBJECT}",
            "bodyMarkdown": f"{self.word}body {_SUBJECT}\n\n![图](/media/{self.image})",
            "tags": [self.tag],
            "language": self.language,
        }


_Answers = dict[str, tuple[int, bytes]]


def _found(answers: _Answers, version: _Version) -> dict[str, set[str]]:
    """Which parts of this text each outlet shows; outlets that show none are left out."""
    found: dict[str, set[str]] = {}
    for key, (_, answer) in answers.items():
        for part, mark in version.marks.items():
            if mark.encode() in answer:
                found.setdefault(key.split(" ")[0], set()).add(part)
    return found


def _statuses(answers: _Answers, version: _Version) -> set[int]:
    """What the addresses of the post and of its image answer, and the writes that name it."""
    own = (
        f"/posts/{version.slug}",
        f"/media/{version.image}",
        f"/media/{_thumbnail(version.image)}",
        f'"slug": "{version.slug}"',
    )
    return {status for key, (status, _) in answers.items() if any(path in key for path in own)}


def _json(answers: _Answers, outlet: str) -> Any:
    (answer,) = [answer for key, (_, answer) in answers.items() if key.split(" ")[0] == outlet]
    return json.loads(answer.partition(b"\r\n\r\n")[2])


def _json_of(answers: _Answers, version: _Version) -> Any:
    _, answer = answers[f"文章页 GET /api/v1/posts/{version.slug}"]
    return json.loads(answer.partition(b"\r\n\r\n")[2])


def _has_total(answer: bytes) -> bool:
    """Whether this is a list that gives the number of its items, which must then be right: one
    page holds them all here, so a larger number would tell of a post that is not shown."""
    try:
        body = json.loads(answer.partition(b"\r\n\r\n")[2])
    except ValueError:
        return False  # an image, XML or nothing
    if not {"items", "total"} <= body.keys():
        return False
    assert body["total"] == len(body["items"]), body
    return True


def _counted(answers: _Answers) -> tuple[bool, int, dict[str, int]]:
    """Whether the writer is among the authors, their number of posts (the status of their page
    instead, when it does not open), and every month with its number of posts."""
    ((status, _),) = [v for key, v in answers.items() if key.split(" ")[0] == "作者主页与篇数"]
    return (
        _HANDLE in [author["handle"] for author in _json(answers, "作者列表")["items"]],
        _json(answers, "作者主页与篇数")["postCount"] if status == 200 else status,
        {month["month"]: month["count"] for month in _json(answers, "月份数")["items"]},
    )


def _assert_hidden(answers: _Answers, version: _Version) -> None:
    assert _found(answers, version) == {}
    assert _statuses(answers, version) == {404}


def _assert_shown(answers: _Answers, version: _Version, month: str) -> None:
    assert _found(answers, version) == _SHOWN
    assert _statuses(answers, version) == {200, 204}
    assert _counted(answers) == (True, 1, _OWNERS_MONTHS | {month: 1})


@dataclass
class _Scene:
    """A writer's post, the site owner who reviews it, and a signed-in reader."""

    writer: httpx.AsyncClient
    owner: httpx.AsyncClient
    reader: httpx.AsyncClient
    other: httpx.AsyncClient  # a second writer
    post_id: uuid.UUID = field(default_factory=uuid.uuid4)
    version: int = 0
    # The month asked for. The database dates a publication by its own clock and lets nobody change
    # it, so this is a guess, made once, until the first approval tells.
    month: str = field(default_factory=lambda: _month_of(datetime.now(UTC)))

    async def upload(self, size: int) -> str:
        response = await self.writer.put(f"{_MEDIA}/{uuid.uuid4()}", content=png(size, 10))
        assert response.status_code == 201, response.text
        return str(response.json()["url"]).removeprefix("/media/")

    def _take(self, response: httpx.Response) -> None:
        assert response.is_success, response.text
        self.version = response.json()["version"]

    async def write(self, text: _Version) -> None:
        if self.version:
            body = text.content | {"version": self.version}
            self._take(await self.writer.put(f"{_POSTS}/{self.post_id}", json=body))
        else:
            body = text.content | {"id": str(self.post_id)}
            self._take(await self.writer.post(_POSTS, json=body))

    async def send(self, action: str) -> None:
        url = f"{_POSTS}/{self.post_id}/{action}"
        self._take(await self.writer.post(url, json={"version": self.version}))

    async def _waiting(self) -> str:
        (item,) = (await self.owner.get(_REVIEWS)).json()["items"]
        return f"{_REVIEWS}/{item['submissionId']}"

    async def send_back(self) -> None:
        response = await self.owner.post(
            f"{await self._waiting()}/return", json={"reason": _REASON}
        )
        assert response.status_code == 204, response.text

    async def approve(self) -> None:
        review = await self._waiting()
        seen = (await self.owner.get(review)).json()["profile"]["seen"]
        response = await self.owner.post(f"{review}/approve", json={"profileSeen": seen})
        assert response.status_code == 200, response.text
        own = await self.writer.get(f"{_POSTS}/{self.post_id}")
        self._take(own)
        self.month = _month_of(datetime.fromisoformat(own.json()["publishedAt"]))

    async def like_and_keep(self, text: _Version) -> None:
        for action in ("like", "favorite"):
            response = await self.reader.post(
                "/api/v1/me/reactions", json={"slug": text.slug, "kind": action, "on": True}
            )
            assert response.status_code == 200, response.text

    async def look(self, *texts: _Version) -> _Answers:
        answers = await public_answers(
            self.reader,
            slugs=[text.slug for text in texts],
            tags=[text.tag for text in texts],
            month=self.month,
            handle=_HANDLE,
            queries=[text.marks[part] for text in texts for part in ("title", "summary", "body")],
            image_names=[text.image for text in texts],
        )
        lists = {key.split(" ")[0] for key, (_, answer) in answers.items() if _has_total(answer)}
        # so that finding no list cannot pass
        assert lists == {
            "首页",
            "最热",
            "排行榜",
            "标签页",
            "按月归档",
            "按作者",
            "搜索",
            "收藏列表",
            "下线文章上的记录",
            "喜欢",
            "关注的人",
        }
        return answers

    async def review_changes_nothing(self, *texts: _Version) -> _Answers:
        """Look before the post is handed in, while it waits and after it was sent back: readers
        get the same to the last byte."""
        # a look counts a read of each public post, which the lists show from then on, so the
        # reads are counted first. Not by a whole look: that would use up one of the reader's
        # few exports an hour.
        for text in texts:
            await self.reader.post(f"/api/v1/posts/{text.slug}/views")
        before = await self.look(*texts)  # builds what search keeps, too
        await self.send("submit")
        assert await self.look(*texts) == before
        await self.send_back()
        assert await self.look(*texts) == before
        return before


@pytest.fixture
def app(postgres_url: str) -> Iterator[FastAPI]:
    """Every outlet switched on, an image bucket of moto's, and a clock that moves on by ten
    seconds whenever it is read, so that no rate limit is met."""
    with mock_aws():
        app = build_app(
            postgres_url,
            media_bucket=BUCKET,
            s3_endpoint_url=ENDPOINT,
            reactions_enabled=True,
            view_count_enabled=True,
            author_profiles_enabled=True,
            author_follows_enabled=True,
            open_writing=True,
        )
        ticks = itertools.count()
        app.state.clock = lambda: _NOW + timedelta(seconds=10 * next(ticks))
        yield app


@pytest.fixture
async def scene(app: FastAPI, postgres_url: str, db_session: AsyncSession) -> AsyncIterator[_Scene]:
    for account in (WRITER, WRITER_B):
        await add_writer(db_session, account)
    await make_profile(db_session, "curry", "站长", user_id=None)
    await make_profile(db_session, _HANDLE, "甲", user_id=WRITER)
    # stored directly: nobody can follow a writer before their first public post
    writer_profile = select(AuthorProfile.id).where(AuthorProfile.handle == _HANDLE)
    db_session.add(
        AuthorFollow(user_id=READER, author_id=(await db_session.scalars(writer_profile)).one())
    )
    await db_session.commit()
    for slug, year in ((_OLDER, 2020), (_NEWER, 2099)):
        at = datetime(year, 6, 1, tzinfo=UTC)
        await make_post(db_session, slug, published_at=at, body=_SUBJECT)
    async with (
        admin_client(postgres_url, app=app, sub=WRITER) as writer,
        same_app_client(app, sub=AUTHOR) as owner,
        same_app_client(app, sub=WRITER_B) as other,
        same_app_client(app, sub=None) as reader,
    ):
        reader.headers.update({"Cookie": f"cx_access={reader_token()}", "Origin": SITE})
        yield _Scene(writer, owner, reader, other)


def test_没通过的内容不公开__每个公开接口都在出口表里(app: FastAPI) -> None:
    """An address added later fails here until somebody says whether it shows posts."""
    served = {
        f"{method} {route.path}"
        for route in iter_route_contexts(app.routes)
        if route.path and not route.path.startswith("/api/v1/admin")
        # a mount has no methods, and must not slip by for that
        for method in getattr(route, "methods", None) or ("GET",)
    }
    asked: dict[str, set[str]] = {}
    for ask in _asks(
        slugs=["a"], tags=["a"], month="2024-05", handle="a", queries=["a"], image_names=["a"]
    ):
        asked.setdefault(ask.outlet, set()).add(ask.operation)

    assert set().union(*_OUTLETS.values()) == served - _NO_OUTLET - _CONSOLE
    assert served >= _CONSOLE
    assert asked == _OUTLETS


async def test_没通过的内容不公开__新文章等待审核或被退回(scene: _Scene) -> None:
    new = _Version("fresh", "en", await scene.upload(20))
    await scene.write(new)

    hidden = await scene.review_changes_nothing(new)

    _assert_hidden(hidden, new)
    assert _counted(hidden) == (False, 404, _OWNERS_MONTHS)
    # the same look finds all of it once it is approved
    await scene.send("submit")
    await scene.approve()
    await scene.like_and_keep(new)
    _assert_shown(await scene.look(new), new, scene.month)


async def test_没通过的内容不公开__已发布的文章改过(scene: _Scene) -> None:
    old = _Version("earlier", "zh", await scene.upload(20))
    new = _Version("fresh", "en", await scene.upload(30))
    await scene.write(old)
    await scene.send("submit")
    await scene.approve()
    await scene.like_and_keep(old)
    await scene.write(new)

    seen = await scene.review_changes_nothing(old, new)

    _assert_hidden(seen, new)
    _assert_shown(seen, old, scene.month)
    assert _json_of(seen, old)["language"] == "zh"
    await scene.send("submit")
    await scene.approve()
    approved = await scene.look(old, new)
    _assert_shown(approved, new, scene.month)
    assert _json_of(approved, new)["language"] == "en"
    assert _found(approved, old) == {}
    # the old address leads to the new one, which nobody was told before
    status, answer = approved[f"文章页 GET /api/v1/posts/{old.slug}"]
    assert (status, f"location: /api/v1/posts/{new.slug}\r\n".encode() in answer) == (301, True)


async def test_没通过的内容不公开__收藏过的文章下线后再提交(scene: _Scene) -> None:
    old = _Version("earlier", "zh", await scene.upload(20))
    new = _Version("fresh", "en", await scene.upload(30))
    await scene.write(old)
    await scene.send("submit")
    await scene.approve()
    await scene.like_and_keep(old)
    _assert_shown(await scene.look(old), old, scene.month)
    await scene.send("unpublish")
    await scene.write(new)

    hidden = await scene.review_changes_nothing(old, new)

    for version in (old, new):
        _assert_hidden(hidden, version)
    assert _counted(hidden) == (False, 404, _OWNERS_MONTHS)
    favorites, export = _json(hidden, "收藏列表"), _json(hidden, "读者的数据导出")
    assert (favorites["items"], favorites["total"]) == ([], 0)
    offline = _json(hidden, "下线文章上的记录")
    assert sorted(item.pop("kind") for item in offline["items"]) == ["favorite", "like"]
    # the kind and the time alone, which tell neither that it was changed nor that it waits
    assert [set(item) for item in offline["items"]] == [{"reactedAt"}] * 2
    for records, at in ((export["likes"], "likedAt"), (export["favorites"], "favoritedAt")):
        (record,) = records
        assert record.pop(at).startswith("20")
        assert record == {"slug": None, "title": None}
    await scene.send("submit")
    await scene.approve()
    _assert_shown(await scene.look(new), new, scene.month)


async def _console(scene: _Scene) -> tuple[list[str], int, int, int, str]:
    """What the site owner's console is told: the titles read most, the writer's number of
    published posts in both places, how many wait for review, and every byte."""
    claims = {"aud": "blog-owner", "type": "owner.query", "sub": AUTHOR, "amr": ...}
    headers = {"Authorization": f"Bearer {sign(KEY, 'admin', **claims)}", "Cookie": ""}
    base = "/api/v1/internal/owner"
    answers = [
        await scene.reader.get(f"{base}/overview", headers=headers),
        await scene.reader.post(f"{base}/users", json={"ids": [WRITER]}, headers=headers),
        await scene.reader.post(f"{base}/user", json={"id": WRITER}, headers=headers),
    ]
    assert [answer.status_code for answer in answers] == [200] * 3
    overview, users, user = [answer.json() for answer in answers]
    assert len(user["published"]) == user["publishedPosts"]
    return (
        [post["title"] for post in overview["topPosts"]],
        users["users"][WRITER]["publishedPosts"],
        user["publishedPosts"],
        len(user["pending"]),
        "".join(answer.text for answer in answers),
    )


async def test_没通过的内容不公开__总后台的统计只算通过了的(scene: _Scene) -> None:
    old = _Version("earlier", "zh", await scene.upload(20))
    new = _Version("fresh", "en", await scene.upload(30))

    async def assert_told(shown: _Version | None, *hidden: _Version, waiting: int = 0) -> None:
        titles, listed, own, pending, everything = await _console(scene)
        assert pending == waiting
        assert _REASON not in everything
        assert titles == ([shown.content["title"]] if shown else [])
        assert (listed, own) == ((1, 1) if shown else (0, 0))
        for text in hidden:
            assert text.word not in everything

    async def read_by_somebody(text: _Version) -> None:
        answer = await scene.reader.post(f"/api/v1/posts/{text.slug}/views")
        assert answer.status_code == 204, answer.text

    async def assert_unchanged_by_reviews(shown: _Version | None, *hidden: _Version) -> None:
        """Written, waiting, withdrawn, waiting again and sent back."""
        await assert_told(shown, *hidden)
        for action in ("submit", "withdraw", "submit"):
            await scene.send(action)
            await assert_told(shown, *hidden, waiting=int(action == "submit"))
        await scene.send_back()
        await assert_told(shown, *hidden)

    # never public
    await scene.write(old)
    await assert_unchanged_by_reviews(None, old)
    await scene.send("submit")
    await scene.approve()
    await read_by_somebody(old)
    await assert_told(old)
    # public, with a change that is not approved
    await scene.write(new)
    await assert_unchanged_by_reviews(old, new)
    # taken down, its views still counted
    await scene.send("unpublish")
    await assert_unchanged_by_reviews(None, old, new)
    await scene.send("submit")
    await scene.approve()
    await assert_told(new, old)


async def test_图片编号不换内容__通过后的每一步(scene: _Scene) -> None:
    name = await scene.upload(20)
    await scene.write(_Version("fresh", "zh", name))
    await scene.send("submit")
    await scene.approve()
    image = f"{_MEDIA}/{uuid.UUID(name[:32])}"
    address = f"/api/v1/media/{name}"
    others = [png(30, 10), jpeg(20, 10)]

    async def public() -> tuple[int, bytes]:
        response = await scene.reader.get(address)
        return response.status_code, response.content

    async def refused(client: httpx.AsyncClient) -> None:
        for data in others:
            response = await client.put(image, content=data)
            assert response.status_code == 409, response.text
            assert response.json()["code"] == "id_in_use"

    approved = await public()
    assert approved == (200, png(20, 10))

    for data in others:
        again = await scene.writer.put(image, content=data)
        assert (again.status_code, again.json()["url"]) == (200, f"/media/{name}")
        assert await public() == approved
        assert (await scene.writer.get(f"{image}/content")).content == approved[1]

    assert (await scene.writer.post(f"{image}/delete")).status_code == 204
    assert (await public())[0] == 404
    for client in (scene.writer, scene.other, scene.owner):
        await refused(client)
        assert (await public())[0] == 404

    assert (await scene.writer.post(f"{image}/restore")).status_code == 200
    assert await public() == approved
    for client in (scene.other, scene.owner):
        await refused(client)
        assert await public() == approved

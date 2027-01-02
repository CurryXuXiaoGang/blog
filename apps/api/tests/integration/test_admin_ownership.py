"""Every writer, the site owner included, reaches only their own posts."""

from __future__ import annotations

import io
import json
import uuid
import zipfile
from collections.abc import Awaitable, Callable, Iterator
from dataclasses import dataclass
from datetime import UTC, datetime
from functools import partial

import boto3
import httpx
import pytest
from fastapi import FastAPI
from moto import mock_aws
from sqlalchemy.ext.asyncio import AsyncSession

from app.content.media.models import Media
from app.content.models import Post, PostWorkingCopy
from tests.image_samples import png
from tests.integration.admin_client import (
    AUTHOR,
    WRITER,
    WRITER_B,
    add_writer,
    admin_client,
    build_app,
    publish_as_owner_approved,
    same_app_client,
)
from tests.integration.posts_factory import make_profile
from tests.integration.test_admin_access import _admin_operations, _review_operations
from tests.integration.test_media_serving import BUCKET, ENDPOINT, _upload

_ME = "/api/v1/admin/me"
_POSTS = "/api/v1/admin/posts"
_TAGS = "/api/v1/admin/tags"
_MEDIA = "/api/v1/admin/media"
_PROFILE = "/api/v1/admin/profile"
_MY_DATA = "/api/v1/admin/my-data"
_EXPORT = f"{_MY_DATA}/export"
_LEAVE = f"{_MY_DATA}/leave"
_QUOTA = "/api/v1/admin/quota"
_CONTENT = {"title": "别人的标题", "summary": "摘要", "bodyMarkdown": "正文"}
# whose content it is, and who reaches for it; AUTHOR is the site owner, whose rows hold NULL
_PAIRS = [(WRITER, WRITER_B), (WRITER, AUTHOR), (AUTHOR, WRITER)]
_PAIR_IDS = ["writer_on_writer", "owner_on_writer", "writer_on_owner"]


async def _create(client: httpx.AsyncClient, slug: str, **content: object) -> str:
    post_id = str(uuid.uuid4())
    payload = {"id": post_id, "slug": slug, **_CONTENT, **content}
    response = await client.post(_POSTS, json=payload)
    assert response.status_code == 201, response.text
    return post_id


async def _publish(client: httpx.AsyncClient, post_id: str, version: int = 1) -> None:
    response = await client.post(f"{_POSTS}/{post_id}/publish", json={"version": version})
    assert response.status_code == 200, response.text


async def _is_owner(client: httpx.AsyncClient) -> bool:
    return bool((await client.get(_ME)).json()["isOwner"])


async def _make_public(app: FastAPI, client: httpx.AsyncClient, post_id: str) -> None:
    """The site owner publishes; another writer's post goes through the owner's approval."""
    if await _is_owner(client):
        await _publish(client, post_id)
    else:
        await publish_as_owner_approved(app, client, post_id)


async def _delete(client: httpx.AsyncClient, post_id: str, version: int = 1) -> httpx.Response:
    return await client.post(f"{_POSTS}/{post_id}/delete", json={"version": version})


async def test_文章管理列表__只列自己的(postgres_url: str, db_session: AsyncSession) -> None:
    await add_writer(db_session, WRITER)
    async with (
        admin_client(postgres_url) as owner,
        admin_client(postgres_url, sub=WRITER, open_writing=True) as writer,
    ):
        owners = {await _create(owner, "a"), await _create(owner, "b")}
        writers = {await _create(writer, "c")}
        owner_list = (await owner.get(_POSTS)).json()
        writer_list = (await writer.get(_POSTS)).json()

    assert (owner_list["total"], writer_list["total"]) == (2, 1)
    assert {item["id"] for item in owner_list["items"]} == owners
    assert {item["id"] for item in writer_list["items"]} == writers


def _answer(response: httpx.Response) -> tuple[int, str | None, bytes]:
    """All that tells one refusal from another."""
    return response.status_code, response.headers.get("content-type"), response.content


@pytest.mark.parametrize("state", ["draft", "published", "deleted"])
@pytest.mark.parametrize(("victim", "actor"), _PAIRS, ids=_PAIR_IDS)
async def test_别人的文章按不存在处理__用别人的编号新建(
    postgres_url: str, db_session: AsyncSession, victim: str, actor: str, state: str
) -> None:
    await add_writer(db_session, WRITER)
    await add_writer(db_session, WRITER_B)
    await make_profile(db_session, "jia", "甲", user_id=WRITER)
    app = build_app(postgres_url, open_writing=True)
    async with admin_client(postgres_url, sub=victim, app=app) as writer:
        post_id = await _create(writer, "theirs")
        if state == "published":
            await _make_public(app, writer, post_id)
        if state == "deleted":
            assert (await _delete(writer, post_id)).status_code == 204
    before = await db_session.get_one(PostWorkingCopy, uuid.UUID(post_id))
    stored = (before.title, before.body_markdown, before.version, before.user_id)
    await db_session.rollback()

    async with admin_client(postgres_url, sub=actor, open_writing=True) as other:
        response = await other.post(_POSTS, json={"id": post_id, "title": "抢占"})
        listed = (await other.get(_POSTS)).json()

    assert response.status_code == 409, response.text
    assert response.json()["code"] == "id_in_use"
    assert "别人的标题" not in response.text
    assert listed["total"] == 0
    after = await db_session.get_one(PostWorkingCopy, uuid.UUID(post_id))
    assert (after.title, after.body_markdown, after.version, after.user_id) == stored


async def test_标签建议只来自自己的文章__各看各的(
    postgres_url: str, db_session: AsyncSession
) -> None:
    await add_writer(db_session, WRITER)
    async with (
        admin_client(postgres_url) as owner,
        admin_client(postgres_url, sub=WRITER, open_writing=True) as writer,
    ):
        await _publish(owner, await _create(owner, "a", tags=["后端"]))
        await _create(writer, "b", tags=["摄影"])
        owner_tags = (await owner.get(_TAGS)).json()
        writer_tags = (await writer.get(_TAGS)).json()

    assert owner_tags == {"items": ["后端"]}
    assert writer_tags == {"items": ["摄影"]}


async def test_标签建议只来自自己的文章__还没写过(
    postgres_url: str, db_session: AsyncSession
) -> None:
    await add_writer(db_session, WRITER)
    async with admin_client(postgres_url) as owner:
        await _create(owner, "a", tags=["后端"])
    async with admin_client(postgres_url, sub=WRITER, open_writing=True) as writer:
        response = await writer.get(_TAGS)

    assert response.json() == {"items": []}


async def _attempt(client: httpx.AsyncClient, operation: str, post_id: str) -> httpx.Response:
    # the version the post really has, so that only ownership can refuse
    version = 2 if operation == "delete" else 3
    url = f"{_POSTS}/{post_id}"
    if operation == "get":
        return await client.get(url)
    if operation == "save":
        content = {"slug": "mine", "title": "抢改", "summary": "改", "bodyMarkdown": "改"}
        return await client.put(url, json={"version": version, **content})
    return await client.post(f"{url}/{operation}", json={"version": version})


async def _post_to_attack(app: FastAPI, client: httpx.AsyncClient, operation: str) -> str:
    """A post on which `_attempt` of the operation would succeed, were it the caller's own."""
    if operation == "delete":
        # only a draft never published can be deleted
        slug, version = "draft-only", 1
        post_id = await _create(client, slug)
    else:
        # published, then edited: there is something to publish, discard or take down
        slug, version = "theirs", 2
        post_id = await _create(client, slug)
        await _make_public(app, client, post_id)
    content = {**_CONTENT, "slug": slug, "title": "未发布的修改"}
    saved = await client.put(f"{_POSTS}/{post_id}", json={"version": version, **content})
    assert saved.status_code == 200, saved.text
    assert saved.json()["version"] == version + 1
    if operation == "withdraw":
        # the site owner's own posts are never under review: theirs is only looked for
        submitted = await client.post(f"{_POSTS}/{post_id}/submit", json={"version": version + 1})
        assert submitted.status_code == 200 or submitted.json()["code"] == "owner_publishes"
    return post_id


async def _status_of_missing(actor: httpx.AsyncClient, operation: str) -> int:
    """What the operation answers for an id nobody has: only the site owner may publish at all."""
    return 403 if operation == "publish" and not await _is_owner(actor) else 404


@pytest.mark.parametrize("operation", ["get", "save", "publish", "unpublish", "discard", "delete"])
@pytest.mark.parametrize(("victim", "actor"), _PAIRS, ids=_PAIR_IDS)
async def test_别人的文章按不存在处理__读和改别人的草稿(
    postgres_url: str, db_session: AsyncSession, victim: str, actor: str, operation: str
) -> None:
    await add_writer(db_session, WRITER)
    await add_writer(db_session, WRITER_B)
    await make_profile(db_session, "jia", "甲", user_id=WRITER)
    app = build_app(postgres_url, open_writing=True)
    async with admin_client(postgres_url, sub=victim, app=app) as writer:
        post_id = await _post_to_attack(app, writer, operation)
        before = (await writer.get(f"{_POSTS}/{post_id}")).json()

    async with admin_client(postgres_url, sub=actor, open_writing=True) as other:
        refused = await _attempt(other, operation, post_id)
        missing = await _attempt(other, operation, str(uuid.uuid4()))
        expected = await _status_of_missing(other, operation)

    async with admin_client(postgres_url, sub=victim, open_writing=True) as writer:
        after = (await writer.get(f"{_POSTS}/{post_id}")).json()

    assert missing.status_code == expected, missing.text
    assert _answer(refused) == _answer(missing)
    assert after == before


async def test_别人的文章按不存在处理__发布写入归属(
    postgres_url: str, db_session: AsyncSession
) -> None:
    await add_writer(db_session, WRITER)
    await make_profile(db_session, "jia", "甲", user_id=WRITER)
    app = build_app(postgres_url, open_writing=True)
    async with (
        admin_client(postgres_url, app=app) as owner,
        same_app_client(app, sub=WRITER) as writer,
    ):
        owners, writers = await _create(owner, "a"), await _create(writer, "b")
        await _publish(owner, owners)
        await publish_as_owner_approved(app, writer, writers)

    assert (await db_session.get_one(Post, uuid.UUID(writers))).user_id == WRITER
    assert (await db_session.get_one(Post, uuid.UUID(owners))).user_id is None


async def test_别人的文章按不存在处理__删掉的草稿仍归原作者(
    postgres_url: str, db_session: AsyncSession
) -> None:
    await add_writer(db_session, WRITER)
    async with (
        admin_client(postgres_url) as owner,
        admin_client(postgres_url, sub=WRITER, open_writing=True) as writer,
    ):
        post_id = await _create(writer, "a")
        assert (await _delete(writer, post_id)).status_code == 204
        # deleting again succeeds for the writer alone
        again = await _delete(writer, post_id)
        refused = await _delete(owner, post_id)

    assert (again.status_code, refused.status_code) == (204, 404)
    assert (await db_session.get_one(PostWorkingCopy, uuid.UUID(post_id))).user_id == WRITER


@dataclass
class _Accounts:
    """Two writers of one running app."""

    app: FastAPI
    victim: httpx.AsyncClient
    actor: httpx.AsyncClient


async def _is_told_only_of_itself(accounts: _Accounts) -> None:
    theirs = (await accounts.victim.get(_ME)).json()
    mine = (await accounts.actor.get(_ME)).json()

    assert mine != theirs


async def _lists_no_posts(accounts: _Accounts) -> None:
    await _create(accounts.victim, "theirs")

    listed = (await accounts.actor.get(_POSTS)).json()

    assert (listed["total"], listed["items"]) == (0, [])


async def _suggests_no_tags(accounts: _Accounts) -> None:
    post_id = await _create(accounts.victim, "theirs", tags=["摄影"])
    await _make_public(accounts.app, accounts.victim, post_id)

    assert (await accounts.actor.get(_TAGS)).json() == {"items": []}


async def _cannot_take_a_post_id(accounts: _Accounts) -> None:
    post_id = await _create(accounts.victim, "theirs")
    before = (await accounts.victim.get(f"{_POSTS}/{post_id}")).json()

    response = await accounts.actor.post(_POSTS, json={"id": post_id, "title": "抢占"})

    assert (response.status_code, response.json()["code"]) == (409, "id_in_use"), response.text
    assert "别人的标题" not in response.text
    assert (await accounts.victim.get(f"{_POSTS}/{post_id}")).json() == before


async def _cannot_reach_a_post(operation: str, accounts: _Accounts) -> None:
    post_id = await _post_to_attack(accounts.app, accounts.victim, operation)
    before = (await accounts.victim.get(f"{_POSTS}/{post_id}")).json()

    refused = await _attempt(accounts.actor, operation, post_id)
    missing = await _attempt(accounts.actor, operation, str(uuid.uuid4()))

    assert missing.status_code == await _status_of_missing(accounts.actor, operation), missing.text
    assert _answer(refused) == _answer(missing)
    assert (await accounts.victim.get(f"{_POSTS}/{post_id}")).json() == before


async def _lists_no_images(accounts: _Accounts) -> None:
    await _upload(accounts.victim)

    listed = (await accounts.actor.get(_MEDIA)).json()

    assert (listed["total"], listed["items"]) == (0, [])


async def _cannot_take_an_image_id(accounts: _Accounts) -> None:
    media_id, name = await _upload(accounts.victim)

    response = await accounts.actor.put(f"{_MEDIA}/{media_id}", content=png(30, 30))

    assert (response.status_code, response.json()["code"]) == (409, "id_in_use"), response.text
    assert name not in response.text
    kept = await accounts.victim.get(f"{_MEDIA}/{media_id}/content")
    assert kept.content == png(20, 10)


async def _refused_like_no_image(
    accounts: _Accounts, method: str, suffix: str, media_id: uuid.UUID
) -> None:
    refused = await accounts.actor.request(method, f"{_MEDIA}/{media_id}{suffix}")
    missing = await accounts.actor.request(method, f"{_MEDIA}/{uuid.uuid4()}{suffix}")

    assert missing.status_code == 404, missing.text
    assert _answer(refused) == _answer(missing)


async def _cannot_read_an_image(accounts: _Accounts) -> None:
    media_id, _ = await _upload(accounts.victim)

    await _refused_like_no_image(accounts, "GET", "/content", media_id)
    assert (await accounts.victim.post(f"{_MEDIA}/{media_id}/delete")).status_code == 204
    await _refused_like_no_image(accounts, "GET", "/content?deleted=true", media_id)


async def _cannot_delete_an_image(accounts: _Accounts) -> None:
    media_id, _ = await _upload(accounts.victim)

    await _refused_like_no_image(accounts, "POST", "/delete", media_id)

    kept = await accounts.victim.get(f"{_MEDIA}/{media_id}/content")
    assert kept.status_code == 200, kept.text


async def _cannot_restore_an_image(accounts: _Accounts) -> None:
    media_id, _ = await _upload(accounts.victim)
    assert (await accounts.victim.post(f"{_MEDIA}/{media_id}/delete")).status_code == 204

    await _refused_like_no_image(accounts, "POST", "/restore", media_id)

    gone = await accounts.victim.get(f"{_MEDIA}/{media_id}/content")
    assert gone.status_code == 404, gone.text


_NOTHING_USED = ("imageBytes", "uploadsToday", "drafts", "pendingReviews")


async def _use_some_of_everything(app: FastAPI, client: httpx.AsyncClient) -> None:
    await _upload(client)
    draft = await _create(client, "kept-draft")
    if not await _is_owner(client):
        submitted = await client.post(f"{_POSTS}/{draft}/submit", json={"version": 1})
        assert submitted.status_code == 200, submitted.text
    await _make_public(app, client, await _create(client, "out"))


async def _counts_only_its_own_usage(accounts: _Accounts) -> None:
    await _use_some_of_everything(accounts.app, accounts.victim)

    mine = (await accounts.actor.get(_QUOTA)).json()

    assert [mine[name] for name in _NOTHING_USED] == [0, 0, 0, 0], mine


async def _reads_only_its_own_profile(accounts: _Accounts) -> None:
    theirs = await accounts.victim.get(_PROFILE)
    mine = await accounts.actor.get(_PROFILE)

    assert (theirs.status_code, mine.status_code) == (200, 200), mine.text
    assert mine.json()["handle"] != theirs.json()["handle"]


async def _changes_only_its_own_profile(accounts: _Accounts) -> None:
    before = (await accounts.victim.get(_PROFILE)).json()

    response = await accounts.actor.put(_PROFILE, json={"name": "改过的", "bio": "改"})

    assert response.status_code == 200, response.text
    assert response.json()["handle"] != before["handle"]
    assert (await accounts.victim.get(_PROFILE)).json() == before


async def _leaves_without_taking_anothers(accounts: _Accounts) -> None:
    post_id = await _create(accounts.victim, "theirs")
    media_id, _ = await _upload(accounts.victim)
    before = (await accounts.victim.get(f"{_POSTS}/{post_id}")).json()
    is_owner = (await accounts.actor.get(_ME)).json()["isOwner"]

    response = await accounts.actor.post(_LEAVE, json={"keepPublished": False, "confirm": True})

    assert response.status_code == (409 if is_owner else 204), response.text
    assert (await accounts.victim.get(f"{_POSTS}/{post_id}")).json() == before
    assert (await accounts.victim.get(f"{_MEDIA}/{media_id}/content")).status_code == 200


async def _export(client: httpx.AsyncClient) -> dict[str, bytes]:
    response = await client.get(_EXPORT)
    assert response.status_code == 200, response.text
    with zipfile.ZipFile(io.BytesIO(response.content)) as archive:
        return {name: archive.read(name) for name in archive.namelist()}


async def _is_told_only_of_its_own_data(accounts: _Accounts) -> None:
    media_id, _ = await _upload(accounts.victim)
    for number in range(3):
        # changed content each time: the same export again would not be counted
        await _create(accounts.victim, f"counted-{number}")
        await _export(accounts.victim)
    # changed since, so that the last one cannot be had again either
    await _create(accounts.victim, "since")
    # the victim's image is lost: only the victim's answer may say so
    storage = boto3.session.Session().client(
        "s3", region_name="ap-southeast-1", endpoint_url=ENDPOINT
    )
    storage.delete_object(Bucket=BUCKET, Key=f"media/{media_id.hex}.png")
    theirs = (await accounts.victim.get(_MY_DATA)).json()
    assert theirs["retryAfterSeconds"] > 0 and not theirs["imagesAvailable"], theirs

    mine = (await accounts.actor.get(_MY_DATA)).json()

    assert (mine["retryAfterSeconds"], mine["imagesAvailable"]) == (0, True), mine


async def _exports_only_its_own_content(accounts: _Accounts) -> None:
    await _post_to_attack(accounts.app, accounts.victim, "publish")  # published, then edited
    draft = await _create(accounts.victim, "their-draft")
    media_id, _ = await _upload(accounts.victim)
    own = await _create(accounts.actor, "mine", title="我的标题", bodyMarkdown="我的正文")
    theirs = await _export(accounts.victim)
    their_names = {
        "posts/theirs.md",
        "posts/theirs.changes.md",
        f"drafts/{draft}.md",
        f"images/{media_id.hex}.png",
    }
    assert their_names <= set(theirs), set(theirs)

    mine = await _export(accounts.actor)

    assert set(mine) == {f"drafts/{own}.md", "profile.json"}
    handle = (await accounts.actor.get(_PROFILE)).json()["handle"]
    assert json.loads(mine["profile.json"])["handle"] == handle
    assert json.loads(theirs["profile.json"])["handle"] != handle
    everything = b"".join(mine.values()).decode()
    assert "别人的标题" not in everything and "未发布的修改" not in everything


async def _is_told_only_the_size_of_its_own(accounts: _Accounts) -> None:
    await _create(accounts.victim, "theirs", bodyMarkdown="别人的正文" * 100)
    await _create(accounts.actor, "mine")

    asked = await accounts.actor.head(_EXPORT)

    assert asked.status_code == 200, asked.headers
    mine = await accounts.actor.get(_EXPORT)
    theirs = await accounts.victim.get(_EXPORT)
    assert asked.headers["content-length"] == str(len(mine.content))
    assert len(theirs.content) != len(mine.content)


_POST = f"{_POSTS}/{{post_id}}"
_IMAGE = f"{_MEDIA}/{{media_id}}"
# one cross-account check for every route of the authoring API: a new route needs one too
# (the inbox path is not one of them: its isolation is tested in test_agent_drafts.py)
ISOLATION_CASES: dict[tuple[str, str], Callable[[_Accounts], Awaitable[None]]] = {
    ("GET", _ME): _is_told_only_of_itself,
    ("GET", _POSTS): _lists_no_posts,
    ("POST", _POSTS): _cannot_take_a_post_id,
    ("GET", _TAGS): _suggests_no_tags,
    ("GET", _QUOTA): _counts_only_its_own_usage,
    ("GET", _PROFILE): _reads_only_its_own_profile,
    ("PUT", _PROFILE): _changes_only_its_own_profile,
    ("GET", _POST): partial(_cannot_reach_a_post, "get"),
    ("PUT", _POST): partial(_cannot_reach_a_post, "save"),
    ("POST", f"{_POST}/publish"): partial(_cannot_reach_a_post, "publish"),
    ("POST", f"{_POST}/unpublish"): partial(_cannot_reach_a_post, "unpublish"),
    ("POST", f"{_POST}/discard"): partial(_cannot_reach_a_post, "discard"),
    ("POST", f"{_POST}/submit"): partial(_cannot_reach_a_post, "submit"),
    ("POST", f"{_POST}/withdraw"): partial(_cannot_reach_a_post, "withdraw"),
    ("POST", f"{_POST}/delete"): partial(_cannot_reach_a_post, "delete"),
    ("GET", _MEDIA): _lists_no_images,
    ("PUT", _IMAGE): _cannot_take_an_image_id,
    ("GET", f"{_IMAGE}/content"): _cannot_read_an_image,
    ("POST", f"{_IMAGE}/delete"): _cannot_delete_an_image,
    ("POST", f"{_IMAGE}/restore"): _cannot_restore_an_image,
    ("GET", _MY_DATA): _is_told_only_of_its_own_data,
    ("GET", _EXPORT): _exports_only_its_own_content,
    ("HEAD", _EXPORT): _is_told_only_the_size_of_its_own,
    ("POST", _LEAVE): _leaves_without_taking_anothers,
}


@pytest.fixture
def media_app(postgres_url: str) -> Iterator[FastAPI]:
    """The app with an image bucket, moto's, and author profiles switched on."""
    with mock_aws():
        yield build_app(
            postgres_url,
            media_bucket=BUCKET,
            s3_endpoint_url=ENDPOINT,
            open_writing=True,
        )


async def test_写作页显示我的额度__受邀作者的四项已用与上限(
    postgres_url: str, db_session: AsyncSession, media_app: FastAPI
) -> None:
    await add_writer(db_session, WRITER)
    await make_profile(db_session, "jia", "甲", user_id=WRITER)
    async with admin_client(postgres_url, sub=WRITER, app=media_app) as writer:
        await _use_some_of_everything(media_app, writer)
        # a deleted image can still be restored, so it still takes up room
        media_id, _ = await _upload(writer)
        assert (await writer.post(f"{_MEDIA}/{media_id}/delete")).status_code == 204
        response = await writer.get(_QUOTA)

    assert response.status_code == 200, response.text
    assert response.json() == {
        "isOwner": False,
        "imageBytes": 2 * len(png(20, 10)),
        "imageBytesLimit": 200 * 1024**2,
        "uploadsToday": 2,
        "uploadsLimit": 20,
        "drafts": 1,
        "draftsLimit": 100,
        "pendingReviews": 1,
        "pendingReviewsLimit": 3,
    }


async def test_写作页显示我的额度__站长没有草稿与等待审核上限(
    postgres_url: str, db_session: AsyncSession, media_app: FastAPI
) -> None:
    await add_writer(db_session, WRITER)
    async with (
        admin_client(postgres_url, app=media_app) as owner,
        same_app_client(media_app, sub=WRITER) as writer,
    ):
        await _use_some_of_everything(media_app, owner)
        await _create(writer, "not-the-owners")
        answer = (await owner.get(_QUOTA)).json()

    assert answer == {
        "isOwner": True,
        "imageBytes": len(png(20, 10)),
        "imageBytesLimit": 2 * 1024**3,
        "uploadsToday": 1,
        "uploadsLimit": 50,
        "drafts": 1,
        "draftsLimit": None,
        "pendingReviews": 0,
        "pendingReviewsLimit": None,
    }


async def test_写作页显示我的额度__上海零点前的上传不算今天的(
    postgres_url: str, db_session: AsyncSession, media_app: FastAPI
) -> None:
    # one minute past 00:00 on 2 March in Asia/Shanghai, which is still 1 March in UTC
    media_app.state.clock = lambda: datetime(2026, 3, 1, 16, 1, tzinfo=UTC)
    before = datetime(2026, 3, 1, 15, 59, tzinfo=UTC)
    await add_writer(db_session, WRITER)
    db_session.add(
        Media(
            id=uuid.uuid4(),
            ext="png",
            width=1,
            height=1,
            size_bytes=7,
            created_at=before,
            updated_at=before,
            user_id=WRITER,
        )
    )
    await db_session.commit()

    async with admin_client(postgres_url, app=media_app, sub=WRITER) as writer:
        answer = (await writer.get(_QUOTA)).json()

    # the image is the writer's, and is counted where the day does not matter
    assert (answer["imageBytes"], answer["uploadsToday"]) == (7, 0)


def test_别人的文章按不存在处理__每条写作路由都登记了隔离用例(postgres_url: str) -> None:
    operations = _admin_operations(build_app(postgres_url))

    # reviews belong to no caller: who reaches them is asserted for each in test_review_read
    assert operations - _review_operations(operations) == set(ISOLATION_CASES)


@pytest.mark.parametrize(
    "route", ISOLATION_CASES, ids=[f"{method} {path}" for method, path in ISOLATION_CASES]
)
@pytest.mark.parametrize(("victim", "actor"), _PAIRS, ids=_PAIR_IDS)
async def test_别人的文章按不存在处理__写作路由隔离用例(
    postgres_url: str,
    db_session: AsyncSession,
    media_app: FastAPI,
    victim: str,
    actor: str,
    route: tuple[str, str],
) -> None:
    await add_writer(db_session, WRITER)
    await add_writer(db_session, WRITER_B)
    for handle, user_id in (("curry", None), ("jia", WRITER), ("yi", WRITER_B)):
        await make_profile(db_session, handle, handle, user_id=user_id)
    async with (
        admin_client(postgres_url, sub=victim, app=media_app) as owning,
        same_app_client(media_app, sub=actor) as other,
    ):
        await ISOLATION_CASES[route](_Accounts(media_app, owning, other))

"""A writer who leaves takes their reviews along, whichever way they leave: what waited can no
longer be approved, and what was not approved stays out of sight."""

from __future__ import annotations

import uuid
from dataclasses import replace
from typing import Any

import httpx
import pytest
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.content.models import Post
from tests.image_samples import png
from tests.integration.admin_client import WRITER, WRITER_B, seen_of
from tests.integration.author_content import stored_rows
from tests.integration.overlap import overlapped
from tests.integration.test_review_account_deleted import _delete_account
from tests.integration.test_review_privacy import (
    _HANDLE,
    _MEDIA,
    _POSTS,
    _REASON,
    _REVIEWS,
    _SHOWN,
    _assert_hidden,
    _found,
    _json_of,
    _Scene,
    _statuses,
    _Version,
    app,
    scene,
)
from tests.integration.test_review_submit import _refused, _rows

__all__ = ["app", "scene"]  # fixtures

_FORMER = {"name": "已注销的作者", "handle": None, "departed": True}

both_ways = pytest.mark.parametrize("keep", [False, True], ids=["全部删除", "保留并匿名"])


async def _leave(scene: _Scene, *, keep: bool) -> httpx.Response:
    return await scene.writer.post(
        "/api/v1/admin/my-data/leave", json={"keepPublished": keep, "confirm": True}
    )


async def _decide(scene: _Scene, decision: str, review: str) -> httpx.Response:
    # the writer's profile as `scene` seeds it
    approval = {"profileSeen": seen_of(_HANDLE, "甲")}
    body = {"reason": _REASON} if decision == "return" else approval
    return await scene.owner.post(f"{review}/{decision}", json=body)


async def _send(scene: _Scene, action: str) -> httpx.Response:
    url = f"{_POSTS}/{scene.post_id}/{action}"
    return await scene.writer.post(url, json={"version": scene.version})


async def _waiting_draft(scene: _Scene) -> tuple[_Version, str]:
    """The scene's post, never public, waits for the owner; its text, and where the review is."""
    text = _Version("fresh", "en", await scene.upload(20))
    await scene.write(text)
    await scene.send("submit")
    return text, await scene._waiting()


async def _assert_gone(
    scene: _Scene, db_session: AsyncSession, review: str, image: str, *, left: int = 0
) -> None:
    """The site owner finds the submission nowhere and can no longer decide on it, which changes
    nothing; `left` is how many others wait."""
    before = await stored_rows(db_session)
    listed = (await scene.owner.get(_REVIEWS)).json()
    assert (len(listed["items"]), listed["total"]) == (left, left)
    assert review not in [f"{_REVIEWS}/{item['submissionId']}" for item in listed["items"]]
    _refused(await scene.owner.get(review), 404, "review_gone")
    shown = await scene.owner.get(f"{review}/images/{uuid.UUID(image[:32])}")
    _refused(shown, 404, "review_gone")
    for decision in ("approve", "return"):
        _refused(await _decide(scene, decision, review), 409, "review_gone")
    assert await stored_rows(db_session) == before


@both_ways
async def test_作者退出写作时删除审核记录__退出后通过(
    scene: _Scene, db_session: AsyncSession, keep: bool
) -> None:
    returned = replace(scene, post_id=uuid.uuid4())
    sent_back = _Version("earlier", "zh", await returned.upload(30))
    await returned.write(sent_back)
    await returned.send("submit")
    await returned.send_back()
    waiting, review = await _waiting_draft(scene)
    theirs = replace(scene, writer=scene.other, post_id=uuid.uuid4(), version=0)
    await theirs.write(_Version("theirs", "zh", await theirs.upload(40)))
    await theirs.send("submit")
    others = [row for row in await _rows(db_session) if row["user_id"] == WRITER_B]
    assert len(await _rows(db_session)) == 3
    assert (await scene.owner.get(review)).status_code == 200  # the owner has it open

    response = await _leave(scene, keep=keep)

    assert response.status_code == 204, response.text
    await _assert_gone(scene, db_session, review, waiting.image, left=1)
    answers = await scene.look(waiting, sent_back)
    for text in (waiting, sent_back):
        _assert_hidden(answers, text)
    # the other writer's alone are left, and with them nothing of the reason or of the account
    assert await _rows(db_session) == others
    stored = repr(await stored_rows(db_session))
    assert _REASON not in stored and WRITER not in stored


@both_ways
async def test_作者退出写作时删除审核记录__修改在等待审核时退出(
    scene: _Scene, db_session: AsyncSession, keep: bool
) -> None:
    old = _Version("earlier", "zh", await scene.upload(20))
    new = _Version("fresh", "en", await scene.upload(30))
    await scene.write(old)
    await scene.send("submit")
    await scene.approve()
    await scene.like_and_keep(old)
    await scene.write(new)
    await scene.send("submit")
    review = await scene._waiting()

    response = await _leave(scene, keep=keep)

    assert response.status_code == 204, response.text
    await _assert_gone(scene, db_session, review, new.image)
    assert await _rows(db_session) == []
    answers = await scene.look(old, new)
    _assert_hidden(answers, new)
    if keep:
        # the writer's own page is gone, and with it the reader's follow; everywhere else readers
        # see what they saw before
        gone = ("按作者", "喜欢")
        shown = {outlet: parts for outlet, parts in _SHOWN.items() if outlet not in gone}
        assert _found(answers, old) == shown
        assert _statuses(answers, old) == {200, 204}
        assert _json_of(answers, old)["author"] == _FORMER
    else:
        _assert_hidden(answers, old)


@both_ways
@pytest.mark.parametrize("decision", ["approve", "return"])
@pytest.mark.parametrize("leave_first", [True, False], ids=["退出在前", "站长在前"])
async def test_作者退出写作时删除审核记录__退出与站长处理同时到达(
    scene: _Scene, db_session: AsyncSession, leave_first: bool, decision: str, keep: bool
) -> None:
    text, review = await _waiting_draft(scene)
    leave, decide = _leave(scene, keep=keep), _decide(scene, decision, review)
    # Leaving is held once the reviews are gone and before the working copies are, the other way
    # round from the owner's request, which is held once it has both; returning changes no copy.
    at_review = decision == "return" and not leave_first

    responses = await overlapped(
        db_session,
        *((leave, decide) if leave_first else (decide, leave)),
        table="post_reviews" if at_review else "post_working_copies",
    )

    left, decided = responses if leave_first else reversed(responses)
    assert left.status_code == 204, left.text
    assert await _rows(db_session) == []
    # the site owner has posts of their own here
    query = select(Post.status, Post.user_id).where(Post.user_id.is_not(None))
    posts = (await db_session.execute(query)).all()
    await db_session.rollback()
    answers = await scene.look(text)
    if leave_first:
        _refused(decided, 409, "review_gone")
    else:
        assert decided.is_success, decided.text
    if leave_first or decision == "return":
        assert posts == []
        _assert_hidden(answers, text)
    elif keep:
        assert posts == [("published", "departed")]
        assert _json_of(answers, text)["author"] == _FORMER
        assert _statuses(answers, text) >= {200}
    else:
        assert posts == [("unpublished", "removed")]
        _assert_hidden(answers, text)
    assert WRITER not in repr(await stored_rows(db_session))


@both_ways
@pytest.mark.parametrize("leave_first", [True, False], ids=["退出在前", "提交在前"])
async def test_作者退出写作时删除审核记录__退出与提交同时到达(
    scene: _Scene, db_session: AsyncSession, leave_first: bool, keep: bool
) -> None:
    text = _Version("fresh", "en", await scene.upload(20))
    await scene.write(text)
    leave, submit = _leave(scene, keep=keep), _send(scene, "submit")

    responses = await overlapped(
        db_session,
        *((leave, submit) if leave_first else (submit, leave)),
        table="authors" if leave_first else "post_reviews",
    )

    left, submitted = responses if leave_first else reversed(responses)
    assert left.status_code == 204, left.text
    if leave_first:
        _refused(submitted, 403, "not_author")
    else:
        assert submitted.status_code == 200, submitted.text
    assert await _rows(db_session) == []
    _assert_hidden(await scene.look(text), text)
    assert WRITER not in repr(await stored_rows(db_session))


@pytest.mark.parametrize("action", ["submit", "withdraw"])
@pytest.mark.parametrize("way", ["全部删除", "保留并匿名", "注销"])
async def test_作者退出写作时删除审核记录__作者自己再提交或撤回(
    scene: _Scene, db_session: AsyncSession, way: str, action: str
) -> None:
    await _waiting_draft(scene)
    if way == "注销":
        gone = await _delete_account(scene.reader)
    else:
        gone = await _leave(scene, keep=way == "保留并匿名")
    assert gone.status_code == 204, gone.text
    before = await stored_rows(db_session)

    response = await _send(scene, action)

    refused: tuple[int, str] = (401, "unauthenticated") if way == "注销" else (403, "not_started")
    _refused(response, *refused)
    assert await stored_rows(db_session) == before


@both_ways
async def test_图片编号不换内容__作者退出后由别人上传(
    scene: _Scene, db_session: AsyncSession, keep: bool
) -> None:
    text, _ = await _waiting_draft(scene)
    await scene.approve()
    address, image = f"/api/v1/media/{text.image}", f"{_MEDIA}/{uuid.UUID(text.image[:32])}"

    async def public() -> tuple[int, bytes]:
        response = await scene.reader.get(address)
        return response.status_code, response.content

    approved = await public()
    assert approved[0] == 200
    assert (await _leave(scene, keep=keep)).status_code == 204
    after: Any = approved if keep else await public()
    assert after[0] == (200 if keep else 404)

    for client in (scene.other, scene.owner):
        for size in (20, 30):
            _refused(await client.put(image, content=png(size, 10, text=True)), 409, "id_in_use")
            assert await public() == after

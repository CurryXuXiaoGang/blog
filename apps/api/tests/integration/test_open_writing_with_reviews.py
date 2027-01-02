"""Open writing together with the review of posts and profiles and the site owner's admin pages:
the owner still decides on what a stopped or switched-off writer handed in, and with the switch off
those pages work as without open writing (add-open-writing D13)."""

from __future__ import annotations

import uuid
from datetime import UTC, datetime
from typing import Any

import httpx
import pytest
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.writers import stop_writing
from tests.integration.admin_client import WRITER, same_app_client
from tests.integration.test_profile_proposals import (
    _NEW_NAME,
    _OLD_BIO,
    _OLD_NAME,
    _Site,
    _stored,
    site,
)

__all__ = ["site"]  # a fixture

_ADMIN = "/api/v1/admin"
_REVIEWS = f"{_ADMIN}/reviews"
_PROFILES = f"{_ADMIN}/profile-reviews"
_SITE_POSTS = f"{_ADMIN}/site/posts"


async def _submit(writer: httpx.AsyncClient, slug: str) -> None:
    post_id = str(uuid.uuid4())
    content = {"slug": slug, "title": slug, "summary": "摘要", "bodyMarkdown": "正文"}
    made = await writer.post(f"{_ADMIN}/posts", json={"id": post_id, **content})
    assert made.status_code == 201, made.text
    sent = await writer.post(f"{_ADMIN}/posts/{post_id}/submit", json={"version": 1})
    assert sent.status_code == 200, sent.text


async def _waiting(owner: httpx.AsyncClient) -> dict[str, str]:
    """Where each waiting submission is decided on, by title."""
    listed = (await owner.get(_REVIEWS)).json()
    assert listed["total"] == len(listed["items"])
    return {item["title"]: f"{_REVIEWS}/{item['submissionId']}" for item in listed["items"]}


async def _approve(owner: httpx.AsyncClient, review: str) -> httpx.Response:
    seen = (await owner.get(review)).json()["profile"]["seen"]
    return await owner.post(f"{review}/approve", json={"profileSeen": seen})


async def _waiting_profile(owner: httpx.AsyncClient) -> dict[str, Any]:
    listed = (await owner.get(_PROFILES)).json()
    assert listed["total"] == 1
    item: dict[str, Any] = listed["items"][0]
    return {"profileId": item["profileId"], "seen": item["seen"]}


async def _end_writing(site: _Site, how: str) -> None:
    if how == "停写":
        async with site.app.state.session_factory() as session:
            assert await stop_writing(session, WRITER, datetime.now(UTC))
            await session.commit()
    else:
        site.app.state.settings.open_writing_enabled = False
    refused = await site.writer.get(f"{_ADMIN}/posts")
    code = "writing_stopped" if how == "停写" else "writing_paused"
    assert (refused.status_code, refused.json()["code"]) == (403, code)


@pytest.mark.parametrize("decision", ["approve", "return"])
@pytest.mark.parametrize("how", ["停写", "关开关"])
async def test_停写的人不能重新开始__停写前提交的文章与资料站长仍能处理(
    site: _Site, db_session: AsyncSession, how: str, decision: str
) -> None:
    await _submit(site.writer, "one")
    await _submit(site.writer, "two")
    assert (await site.save(_NEW_NAME)).status_code == 200
    await _end_writing(site, how)

    body = await _waiting_profile(site.owner)
    if decision == "return":
        body["reason"] = "请换一个"
    decided = await site.owner.post(f"{_PROFILES}/{decision}", json=body)
    assert decided.status_code == 204, decided.text
    name = _NEW_NAME if decision == "approve" else _OLD_NAME
    assert (await _stored(db_session))[0] == name

    reviews = await _waiting(site.owner)
    assert set(reviews) == {"one", "two"}
    assert (await _approve(site.owner, reviews["one"])).status_code == 200
    returned = await site.owner.post(f"{reviews['two']}/return", json={"reason": "请注明出处"})
    assert returned.status_code == 204, returned.text

    (post,) = (await site.owner.get(_SITE_POSTS)).json()["items"][:1]
    down = await site.owner.post(
        f"{_SITE_POSTS}/{post['id']}/unpublish", json={"reason": "示例原因"}
    )
    assert down.status_code == 204, down.text


async def test_开放写作开关__关着时审资料_后台_下线与恢复照常(
    site: _Site, db_session: AsyncSession
) -> None:
    await _submit(site.writer, "one")
    assert (await site.save(_NEW_NAME, _OLD_BIO)).status_code == 200
    await _end_writing(site, "关开关")

    assert (await site.owner.get(f"{_ADMIN}/site")).status_code == 200
    body = await _waiting_profile(site.owner)
    assert (await site.owner.post(f"{_PROFILES}/approve", json=body)).status_code == 204
    assert (await _approve(site.owner, (await _waiting(site.owner))["one"])).status_code == 200
    posts = (await site.owner.get(_SITE_POSTS)).json()["items"]
    (post,) = [p for p in posts if p["title"] == "one"]
    address = f"{_SITE_POSTS}/{post['id']}"
    async with same_app_client(site.app, sub=None) as reader:
        assert (await reader.get("/api/v1/authors/jia")).json()["name"] == _NEW_NAME
        assert (
            await site.owner.post(f"{address}/unpublish", json={"reason": "示例原因"})
        ).status_code == 204
        assert (await reader.get("/api/v1/posts/one")).status_code == 404
    # only a post that was made anonymous is restored; this one is its writer's
    refused = await site.owner.post(f"{address}/restore")
    assert (refused.status_code, refused.json()["code"]) == (409, "not_restorable")

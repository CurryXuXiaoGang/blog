"""A writer taken off the list by hand: their submissions are out of the site owner's sight until
they are on it again. Only being listed counts, not whether they may write now."""

from __future__ import annotations

import uuid
from collections.abc import AsyncIterator
from datetime import timedelta

import httpx
import pytest
from fastapi import FastAPI
from sqlalchemy import delete
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.writers import AuthorAccount
from tests.integration.admin_client import WRITER, WRITER_B, add_writer, same_app_client
from tests.integration.test_media_serving import _DATA
from tests.integration.test_review_decide import (
    _approve,
    _approved,
    _decide,
    _jia,
    _return,
    _shown,
    _stored,
    reader,
)
from tests.integration.test_review_read import _NOW, _REVIEWS, _submit, _wire, _with_image
from tests.integration.test_review_submit import (
    _draft,
    _refused,
    _rows,
    _writers,
    app,
    owner,
    writer,
)

__all__ = ["_jia", "_writers", "app", "owner", "reader", "writer"]  # fixtures


@pytest.fixture
async def other(writer: httpx.AsyncClient, app: FastAPI) -> AsyncIterator[httpx.AsyncClient]:
    """The second writer, in the app that `writer` keeps running."""
    async with same_app_client(app, sub=WRITER_B) as client:
        yield client


async def _take_off(session: AsyncSession, user_id: str) -> None:
    """By hand, as no code does it: a writer who leaves takes their reviews along."""
    await session.execute(delete(AuthorAccount).where(AuthorAccount.user_id == user_id))
    await session.commit()


async def _listed(owner: httpx.AsyncClient, **params: int) -> tuple[int, list[str]]:
    """The total, and the submissions on the page."""
    response = await owner.get(_REVIEWS, params=params)
    assert response.status_code == 200, response.text
    body = response.json()
    return body["total"], [item["submissionId"] for item in body["items"]]


@pytest.mark.parametrize("decision", ["approve", "return"], ids=["加回后通过", "加回后退回"])
async def test_不在名单里的作者的提交不显示__移出名单再加回(
    writer: httpx.AsyncClient,
    other: httpx.AsyncClient,
    owner: httpx.AsyncClient,
    reader: httpx.AsyncClient,
    db_session: AsyncSession,
    decision: str,
) -> None:
    post_id, image = await _with_image(writer, db_session)
    hidden = await _submit(writer, db_session, post_id)
    kept = await _submit(other, db_session, await _draft(db_session, user_id=WRITER_B, slug="yi"))
    review, unknown = f"{_REVIEWS}/{hidden}", f"{_REVIEWS}/{uuid.uuid4()}"
    before = await _stored(db_session)
    await _take_off(db_session, WRITER)

    listed = await _listed(owner)
    detail = await owner.get(review)
    picture = await owner.get(f"{review}/images/{image}")

    found = (listed, detail.status_code, picture.status_code)
    assert found == ((1, [kept]), 404, 404)
    _refused(detail, 404, "review_gone")
    _refused(picture, 404, "review_gone")
    assert _wire(detail) == _wire(await owner.get(unknown))
    assert _wire(picture) == _wire(await owner.get(f"{unknown}/images/{image}"))
    for refused in (await _approve(owner, hidden), await _return(owner, hidden)):
        _refused(refused, 409, "review_gone")
    assert await _shown(reader) is None
    # the review is among these rows
    assert await _stored(db_session) == before
    assert hidden in [str(row["submission_id"]) for row in await _rows(db_session)]

    await add_writer(db_session, WRITER)

    total, submissions = await _listed(owner)
    assert (total, set(submissions)) == (2, {hidden, kept})
    assert (await owner.get(review)).status_code == 200
    assert (await owner.get(f"{review}/images/{image}")).content == _DATA
    decided = await _decide(owner, decision, hidden)
    if decision == "approve":
        _approved(decided)
        assert await _shown(reader) == "标题"
    else:
        assert decided.is_success, decided.text
        assert await _shown(reader) is None
        (row,) = [row for row in await _rows(db_session) if row["post_id"] == post_id]
        assert row["state"] == "returned"
    assert await _listed(owner) == (1, [kept])


async def test_不在名单里的作者的提交不显示__藏起一条后的分页(
    writer: httpx.AsyncClient,
    other: httpx.AsyncClient,
    owner: httpx.AsyncClient,
    app: FastAPI,
    db_session: AsyncSession,
) -> None:
    submissions = []
    for hour, (client, user_id) in enumerate(
        [(writer, WRITER), (other, WRITER_B), (writer, WRITER)]
    ):
        post_id = await _draft(db_session, user_id=user_id, slug=f"post-{hour}")
        app.state.clock = lambda hour=hour: _NOW + timedelta(hours=hour)
        submissions.append(await _submit(client, db_session, post_id))
    first, _, last = submissions
    await _take_off(db_session, WRITER_B)

    pages = [await _listed(owner, page=page, page_size=1) for page in (1, 2, 3)]

    assert pages == [(2, [first]), (2, [last]), (2, [])]


async def test_不在名单里的作者的提交不显示__名单还在就照常审核_以后停写也不能藏(
    writer: httpx.AsyncClient,
    owner: httpx.AsyncClient,
    reader: httpx.AsyncClient,
    db_session: AsyncSession,
) -> None:
    """Guards what comes later: a writer who may not write for now stays on the list, and what
    they handed in before is still reviewed (design D20)."""
    approved = await _submit(writer, db_session, await _draft(db_session))
    returned = await _submit(writer, db_session, await _draft(db_session, slug="second"))

    total, submissions = await _listed(owner)
    passed = await _approve(owner, approved)
    sent_back = await _return(owner, returned)

    assert (total, set(submissions)) == (2, {approved, returned})
    _approved(passed)
    assert sent_back.is_success, sent_back.text
    assert await _shown(reader) == "标题"
    (row,) = await _rows(db_session)
    assert (str(row["submission_id"]), row["state"]) == (returned, "returned")

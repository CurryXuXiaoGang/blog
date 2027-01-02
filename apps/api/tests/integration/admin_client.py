"""The real app as the author's browser sees it; only the login service's key endpoint is fake."""

from __future__ import annotations

import hashlib
import json
import uuid
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from types import EllipsisType
from typing import Any

import httpx
from fastapi import FastAPI
from pydantic import SecretStr
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.content.review.models import PostReview
from app.core.config import Settings
from app.core.writers import AuthorAccount
from app.main import create_app
from tests.auth_keys import ISSUER, jwks, make_keypair, sign

# fake account ids
AUTHOR = "900000000123"
STRANGER = "900000000456"
WRITER = "900000000789"  # let in while listed, and open writing is on
WRITER_B = "900000000987"  # a second writer
SITE = "https://blog.curryxu.com"

KEY, JWK = make_keypair("admin")


def token(*, mfa: bool = True, sub: str = AUTHOR, **claims: object) -> str:
    return sign(KEY, "admin", sub=sub, amr=["pwd", "otp", "mfa"] if mfa else ..., **claims)


async def add_writer(session: AsyncSession, user_id: str) -> None:
    session.add(AuthorAccount(user_id=user_id))
    await session.commit()


def open_writing_in(app: FastAPI) -> None:
    """What `build_app(open_writing=True)` makes, of an app that another test wants closed."""
    app.state.settings.author_profiles_enabled = True
    app.state.settings.open_writing_enabled = True


def seen_of(handle: str, name: str, bio: str = "") -> str:
    """The `profileSeen` of a profile to be published (add-profile-review D4)."""
    text = json.dumps([handle, name, bio], ensure_ascii=False)
    return hashlib.sha256(text.encode()).hexdigest()


def _serve_keys(_: httpx.Request) -> httpx.Response:
    return httpx.Response(200, json=jwks(JWK))


@asynccontextmanager
async def admin_client(
    postgres_url: str,
    *,
    mfa: bool = True,
    sub: str = AUTHOR,
    origin: str | None = SITE,
    author: str | None = AUTHOR,
    cookie: str | EllipsisType | None = ...,  # ... is a token built from mfa and sub
    app: FastAPI | None = None,
    open_writing: bool = False,
) -> AsyncIterator[httpx.AsyncClient]:
    """Requests carry the cx_access cookie and Origin unless given as None."""
    app = app or build_app(postgres_url, author=author, open_writing=open_writing)
    headers = {}
    if cookie is ...:
        cookie = token(mfa=mfa, sub=sub)
    if cookie is not None:
        headers["Cookie"] = f"cx_access={cookie}"
    if origin is not None:
        headers["Origin"] = origin
    transport = httpx.ASGITransport(app=app, raise_app_exceptions=False)
    async with (
        app.router.lifespan_context(app),
        httpx.AsyncClient(transport=httpx.MockTransport(_serve_keys)) as keys,
        httpx.AsyncClient(transport=transport, base_url="http://test", headers=headers) as client,
    ):
        app.state.token_verifier.http = keys
        yield client


def same_app_client(app: FastAPI, *, sub: str | None) -> httpx.AsyncClient:
    """Another caller of an app that an `admin_client` keeps running; None is a reader, who
    sends no cookie and no Origin."""
    headers = {} if sub is None else {"Cookie": f"cx_access={token(sub=sub)}", "Origin": SITE}
    transport = httpx.ASGITransport(app=app, raise_app_exceptions=False)
    return httpx.AsyncClient(transport=transport, base_url="http://test", headers=headers)


def build_app(
    postgres_url: str, *, author: str | None = AUTHOR, open_writing: bool = False, **settings: Any
) -> FastAPI:
    """With `open_writing`, both switches that it takes are on, so a listed writer may write."""
    if open_writing:
        settings["author_profiles_enabled"] = True
    # every setting the guard reads is explicit, whatever the developer's shell exports
    return create_app(
        Settings(
            app_env="local",
            database_url=postgres_url,
            public_site_url=SITE,
            auth_service_url=ISSUER,
            author_account_id=None if author is None else SecretStr(author),
            open_writing_enabled=open_writing,
            **settings,
        )
    )


async def publish_as_owner_approved(
    app: FastAPI, writer_client: httpx.AsyncClient, post_id: uuid.UUID | str
) -> None:
    """Submit a writer's post and have the site owner approve it, in an app that an `admin_client`
    keeps running. Its version is one higher afterwards."""
    url = f"/api/v1/admin/posts/{post_id}"
    version = (await writer_client.get(url)).json()["version"]
    submitted = await writer_client.post(f"{url}/submit", json={"version": version})
    assert submitted.status_code == 200, submitted.text
    async with app.state.session_factory() as session:
        statement = select(PostReview.submission_id).where(
            PostReview.post_id == uuid.UUID(str(post_id))
        )
        submission = (await session.scalars(statement)).one()
    async with same_app_client(app, sub=AUTHOR) as owner:
        review = f"/api/v1/admin/reviews/{submission}"
        seen = (await owner.get(review)).json()["profile"]["seen"]
        approved = await owner.post(f"{review}/approve", json={"profileSeen": seen})
    assert approved.status_code == 200, approved.text

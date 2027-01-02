from __future__ import annotations

import uuid
from collections.abc import Sequence
from datetime import datetime

from sqlalchemy import delete
from sqlalchemy.ext.asyncio import AsyncSession

from app.content.authors.models import AuthorProfile
from app.content.models import Post, PostSlug
from app.content.tags import clean_tags


async def make_profile(
    session: AsyncSession, handle: str, name: str, *, user_id: str | None, bio: str = ""
) -> None:
    """Seeds the owner too: the migrated row is there only until the first cleanup, so whatever
    holds the handle is replaced, whichever test runs first."""
    await session.execute(delete(AuthorProfile).where(AuthorProfile.handle == handle))
    session.add(AuthorProfile(user_id=user_id, handle=handle, name=name, bio=bio))
    await session.commit()


async def make_post(
    session: AsyncSession,
    slug: str,
    *,
    status: str = "published",
    published_at: datetime | None,
    updated_at: datetime | None = None,
    title: str | None = None,
    summary: str = "摘要",
    body: str = "",
    old_slugs: Sequence[str] = (),
    tags: Sequence[str] = (),
    language: str | None = None,
    user_id: str | None = None,
    post_id: uuid.UUID | None = None,
) -> Post:
    """Insert and commit one post with its current slug and any former slugs."""
    names, keys = clean_tags(tags)
    post = Post(
        id=post_id or uuid.uuid4(),
        tags=names,
        tag_keys=keys,
        title=title or slug,
        summary=summary,
        body_markdown=body,
        status=status,
        published_at=published_at,
        user_id=user_id,
    )
    # leave the columns to their server defaults when there is nothing to say
    if language:
        post.language = language
    if stamp := updated_at or published_at:
        post.updated_at = stamp
    session.add(post)
    await session.flush()
    session.add(PostSlug(slug=slug, post_id=post.id, is_current=True))
    session.add_all(PostSlug(slug=old, post_id=post.id, is_current=False) for old in old_slugs)
    await session.commit()
    return post

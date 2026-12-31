from __future__ import annotations

import re

from sqlalchemy.ext.asyncio import AsyncSession

from app.content.authors import repositories
from app.content.authors.models import AuthorProfile
from app.content.authors.schemas import AuthorList, PublicAuthor
from app.core.errors import NotFoundError

_HANDLE = re.compile(r"[a-z0-9-]{2,30}")


def _public(profile: AuthorProfile, post_count: int) -> PublicAuthor:
    return PublicAuthor(
        handle=profile.handle, name=profile.name, bio=profile.bio, post_count=post_count
    )


async def list_authors(session: AsyncSession) -> AuthorList:
    rows = await repositories.list_published_authors(session)
    return AuthorList(items=[_public(profile, count) for profile, count in rows])


async def get_author(session: AsyncSession, handle: str) -> PublicAuthor:
    # anything else cannot be stored, and PostgreSQL rejects NUL in a query parameter
    row = await repositories.find_author(session, handle) if _HANDLE.fullmatch(handle) else None
    if row is None:
        raise NotFoundError("作者不存在", headers={"Cache-Control": "no-store"})
    profile, count = row
    return _public(profile, count)

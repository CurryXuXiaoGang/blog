from __future__ import annotations

from app.core.schemas import CamelModel


class PublicAuthor(CamelModel):
    handle: str
    name: str
    bio: str
    post_count: int


class AuthorList(CamelModel):
    items: list[PublicAuthor]

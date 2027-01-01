from __future__ import annotations

import asyncio
import re
from datetime import UTC
from typing import cast

from sqlalchemy.ext.asyncio import AsyncSession

from app.content.models import Language
from app.content.schemas import Byline
from app.content.search.index import IndexedPost, SearchIndex
from app.content.search.related import rank_related
from app.content.search.schemas import (
    RelatedPost,
    RelatedPosts,
    SearchHit,
    SearchPage,
    Segment,
)
from app.content.search.text import Segment as TextSegment
from app.content.search.text import mark, matches, snippet, term_patterns
from app.core.errors import BadRequestError, NotFoundError

_MAX_QUERY_LENGTH = 50
_TITLE_WEIGHT, _SUMMARY_WEIGHT, _BODY_WEIGHT = 10, 4, 1


class SearchFailed(Exception):
    """A fault while matching; says what kind, never what was searched for."""


def clean_query(raw: str) -> str:
    """The query without outer space, or an error that does not quote it."""
    query = raw.strip()
    if not query:
        raise BadRequestError("Nothing to search for", extra={"code": "query_blank"})
    if len(query) > _MAX_QUERY_LENGTH:
        raise BadRequestError(
            f"Use {_MAX_QUERY_LENGTH} characters or fewer", extra={"code": "query_too_long"}
        )
    if not any(character.isalnum() for character in query):
        raise BadRequestError("Enter some letters or numbers", extra={"code": "query_no_text"})
    return query


async def search_posts(
    session: AsyncSession,
    index: SearchIndex,
    query: str,
    *,
    page: int,
    page_size: int,
    with_authors: bool,
) -> SearchPage:
    """Posts that contain every term of `query`, which `clean_query` has passed."""
    posts = await index.snapshot(session)
    return await asyncio.to_thread(_search, posts, query, page, page_size, with_authors)


def _search(
    posts: list[IndexedPost], query: str, page: int, page_size: int, with_authors: bool
) -> SearchPage:
    try:
        patterns = term_patterns(_distinct(query))
        found = [p for p in posts if matches(patterns, p.title, p.summary, p.body)]
        found.sort(key=lambda post: (_score(patterns, post), post.published_at), reverse=True)
        offset = (page - 1) * page_size
        return SearchPage(
            items=[
                _hit(patterns, post, with_authors) for post in found[offset : offset + page_size]
            ],
            total=len(found),
            page=page,
            page_size=page_size,
        )
    except Exception as error:
        # Unhandled errors are logged, and the message of this one may quote the query or a
        # pattern made from it: only its type and where it happened go on.
        raise SearchFailed(type(error).__name__).with_traceback(error.__traceback__) from None


def _distinct(query: str) -> str:
    """Each term once, whatever its case: a repeated one would weigh more (design D4)."""
    return " ".join({term.lower(): term for term in query.split()}.values())


def _score(patterns: list[re.Pattern[str]], post: IndexedPost) -> int:
    fields = (
        (post.title, _TITLE_WEIGHT),
        (post.summary, _SUMMARY_WEIGHT),
        (post.body, _BODY_WEIGHT),
    )
    return sum(weight for p in patterns for field, weight in fields if p.search(field))


def _shown(post: IndexedPost, with_authors: bool) -> Byline | None:
    """A departed writer's post says so even with profiles off, or it would pass for the site's."""
    author = post.author
    return author if with_authors or (author and author.departed) else None


def _hit(patterns: list[re.Pattern[str]], post: IndexedPost, with_authors: bool) -> SearchHit:
    return SearchHit(
        slug=post.slug,
        title=_segments(mark(patterns, post.title)),
        published_at=post.published_at.astimezone(UTC),
        snippet=_segments(snippet(patterns, post.body, post.summary)),
        language=cast(Language, post.language),
        author=_shown(post, with_authors),
    )


def _segments(segments: list[TextSegment]) -> list[Segment]:
    return [Segment(text=segment.text, hit=segment.hit) for segment in segments]


async def related_posts(
    session: AsyncSession, index: SearchIndex, slug: str, *, with_authors: bool
) -> RelatedPosts:
    posts = await index.snapshot(session)
    current = next((post for post in posts if post.slug == slug), None)
    if current is None:
        # former slugs too: the page asks with the current one
        raise NotFoundError("Post not found", headers={"Cache-Control": "no-store"})
    ranked = await asyncio.to_thread(rank_related, current, posts)
    return RelatedPosts(
        items=[
            RelatedPost(
                slug=post.slug,
                title=post.title,
                published_at=post.published_at.astimezone(UTC),
                language=cast(Language, post.language),
                author=_shown(post, with_authors),
            )
            for post in ranked
        ]
    )

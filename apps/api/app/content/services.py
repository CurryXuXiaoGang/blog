from __future__ import annotations

import re
from datetime import UTC

from sqlalchemy import Row
from sqlalchemy.ext.asyncio import AsyncSession

from app.content import repositories
from app.content.models import Post
from app.content.schemas import PostDetail, PostLink, PostPage, PostSummary
from app.core.errors import NotFoundError

_HAN = re.compile(r"[\u4e00-\u9fff]")
_WORD = re.compile(r"[A-Za-z0-9]+")
# the "](address)" of a link or image; the address may hold one level of parentheses
_LINK_TARGET = re.compile(r"\]\((?:[^()]|\([^()]*\))*\)")
# real HTML only, so that the "<" of "i<n" cannot reach a ">" further down the text:
# a tag name with well-formed ASCII attributes, a comment, or a <scheme:...> autolink
_ATTRIBUTE = r"""\s+[A-Za-z_:][A-Za-z0-9_.:-]*(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'=<>`]+))?"""
_TAG = re.compile(
    rf"<[A-Za-z][A-Za-z0-9-]*(?:{_ATTRIBUTE})*\s*/?>"
    r"|</[A-Za-z][A-Za-z0-9-]*\s*>"
    r"|<!--(?s:.*?)-->"
    r"|<[A-Za-z][A-Za-z0-9+.-]+:[^\s<>]*>"
)
# ASCII only, so that Chinese text written right after an address still counts
_URL = re.compile(r"https?://[A-Za-z0-9\-._~:/?#\[\]@!$&'()*+,;=%]+")
SLUG = re.compile(r"[a-z0-9-]{1,100}")


def reading_minutes(body_markdown: str) -> int:
    """400 Chinese characters or 200 words a minute, rounded up, never less than 1."""
    text = body_markdown
    for noise, rest in ((_LINK_TARGET, "]"), (_TAG, " "), (_URL, " ")):
        text = noise.sub(rest, text)
    # a word weighs two characters, which keeps the rounding in integers
    weight = len(_HAN.findall(text)) + 2 * len(_WORD.findall(text))
    return max(1, -(-weight // 400))


def public_url(public_site_url: str, slug: str) -> str:
    return f"{public_site_url}/posts/{slug}/"


def _summary(post: Post, slug: str, public_site_url: str) -> PostSummary:
    assert post.published_at  # the published_at_set constraint covers published posts
    return PostSummary(
        slug=slug,
        title=post.title,
        summary=post.summary,
        cover_image_url=None,
        url=public_url(public_site_url, slug),
        published_at=post.published_at.astimezone(UTC),
        updated_at=post.updated_at.astimezone(UTC),
        reading_minutes=reading_minutes(post.body_markdown),
    )


async def list_posts(
    session: AsyncSession, *, page: int, page_size: int, public_site_url: str
) -> PostPage:
    total = await repositories.count_published(session)
    offset = (page - 1) * page_size
    # past the end there is nothing to fetch, and a huge page would overflow the database offset
    rows = (
        await repositories.list_published(session, offset=offset, limit=page_size)
        if offset < total
        else []
    )
    return PostPage(
        items=[_summary(post, slug, public_site_url) for post, slug in rows],
        page=page,
        page_size=page_size,
        total=total,
    )


def _link(row: Row[Post, str] | None) -> PostLink | None:
    return PostLink(slug=row[1], title=row[0].title) if row else None


async def get_post(session: AsyncSession, slug: str, *, public_site_url: str) -> PostDetail | str:
    """The published post at `slug`, or its current slug when `slug` is a former one."""
    # anything else cannot be stored, and PostgreSQL rejects NUL in a query parameter
    row = await repositories.find_published(session, slug) if SLUG.fullmatch(slug) else None
    if row is None:
        # the same answer for unknown, draft and unpublished, so none can be told apart
        raise NotFoundError("文章不存在", headers={"Cache-Control": "no-store"})
    post, current_slug = row
    if current_slug != slug:
        return current_slug
    previous = await repositories.find_neighbour(session, post, newer=False)
    following = await repositories.find_neighbour(session, post, newer=True)
    return PostDetail(
        **_summary(post, slug, public_site_url).model_dump(),
        body_markdown=post.body_markdown,
        previous=_link(previous),
        next=_link(following),
        tags=post.tags,
    )

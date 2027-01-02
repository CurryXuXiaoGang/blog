from __future__ import annotations

import logging
import re
import unicodedata
import uuid
from datetime import UTC
from typing import cast

from sqlalchemy import Row
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.ext.asyncio import AsyncSession

from app.content import repositories
from app.content.authors.models import AuthorProfile
from app.content.authors.service import HANDLE
from app.content.media import service as media
from app.content.models import Language, Post
from app.content.schemas import (
    Byline,
    MonthCount,
    MonthList,
    PostDetail,
    PostLink,
    PostListItem,
    PostPage,
    PostSummary,
    SortKey,
    TagCount,
    TagList,
)
from app.content.search.plain import URL
from app.content.tags import tag_key
from app.core.errors import NotFoundError
from app.core.writers import KEPT_OWNER

logger = logging.getLogger(__name__)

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
SLUG = re.compile(r"[a-z0-9-]{1,100}")
# what stands for the writer of a post kept by someone who left (the feed words it in both)
FORMER_AUTHOR = "已注销的作者"
# and for a writer without a profile, where a name has to be given
NO_PEN_NAME = "未署名"


def reading_minutes(body_markdown: str) -> int:
    """400 Chinese characters or 200 words a minute, rounded up, never less than 1."""
    text = body_markdown
    for noise, rest in ((_LINK_TARGET, "]"), (_TAG, " "), (URL, " ")):
        text = noise.sub(rest, text)
    # a word weighs two characters, which keeps the rounding in integers
    weight = len(_HAN.findall(text)) + 2 * len(_WORD.findall(text))
    return max(1, -(-weight // 400))


def public_url(public_site_url: str, slug: str) -> str:
    return f"{public_site_url}/posts/{slug}/"


def former_byline() -> Byline:
    """The byline of a post whose writer left and kept it."""
    return Byline(name=FORMER_AUTHOR, handle=None, departed=True)


def _byline(post: Post, profile: AuthorProfile | None, *, with_authors: bool) -> Byline | None:
    # even with profiles off, or the post would pass for the site owner's
    if post.user_id == KEPT_OWNER:
        return former_byline()
    if not with_authors or profile is None:
        return None
    return Byline(name=profile.name, handle=profile.handle, departed=False)


def _summary(
    post: Post,
    slug: str,
    author: Byline | None,
    public_site_url: str,
    cover_image_url: str | None = None,
) -> PostSummary:
    assert post.published_at  # the published_at_set constraint covers published posts
    return PostSummary(
        slug=slug,
        title=post.title,
        summary=post.summary,
        cover_image_url=cover_image_url,
        url=public_url(public_site_url, slug),
        published_at=post.published_at.astimezone(UTC),
        updated_at=post.updated_at.astimezone(UTC),
        reading_minutes=reading_minutes(post.body_markdown),
        language=cast(Language, post.language),  # the column's check allows nothing else
        author=author,
    )


def _wanted_key(name: str) -> str:
    """The match key a reader asks for; empty, which no stored tag has, for a name that cannot
    be one (PostgreSQL also rejects NUL in a query parameter)."""
    if any(unicodedata.category(char) == "Cc" for char in name):
        return ""
    return tag_key(name)


async def list_posts(
    session: AsyncSession,
    *,
    page: int,
    page_size: int,
    public_site_url: str,
    tag: str | None = None,
    month: str | None = None,
    language: Language | None = None,
    author: str | None = None,
    with_authors: bool,
    with_views: bool,
    with_likes: bool,
    sort: SortKey = "latest",
    likes_enabled: bool = False,
    views_enabled: bool = False,
    follows_enabled: bool = False,
    followed_by: str | None = None,
) -> PostPage:
    sorts: list[SortKey] = ["latest"]
    if likes_enabled:
        sorts.append("likes")
    if views_enabled:
        sorts.append("views")
    if sort not in sorts:
        raise NotFoundError("没有这种排序", headers={"Cache-Control": "no-store"})
    key = None if tag is None else _wanted_key(tag)
    # nobody is found with the feature off, nor by what cannot be a handle (NUL included)
    if author is not None and not (with_authors and HANDLE.fullmatch(author)):
        return PostPage(
            items=[],
            page=page,
            page_size=page_size,
            total=0,
            sorts=sorts,
            following=follows_enabled,
        )
    total = await repositories.count_published(
        session,
        tag_key=key,
        month=month,
        language=language,
        author=author,
        sort=sort,
        followed_by=followed_by,
    )
    offset = (page - 1) * page_size
    # past the end there is nothing to fetch, and a huge page would overflow the database offset
    rows = (
        await repositories.list_published(
            session,
            offset=offset,
            limit=page_size,
            tag_key=key,
            month=month,
            language=language,
            author=author,
            with_views=with_views,
            with_likes=with_likes,
            sort=sort,
            followed_by=followed_by,
        )
        if offset < total
        else []
    )
    covers = await media.cover_urls(
        session,
        [(row.Post.user_id, row.Post.body_markdown) for row in rows],
        public_site_url=public_site_url,
    )
    return PostPage(
        items=[
            PostListItem(
                **_summary(
                    row.Post,
                    row.slug,
                    _byline(row.Post, row.AuthorProfile, with_authors=with_authors),
                    public_site_url,
                    cover,
                ).model_dump(),
                tags=row.Post.tags,
                views=row.views,
                likes=row.likes,
            )
            for row, cover in zip(rows, covers, strict=True)
        ],
        page=page,
        page_size=page_size,
        total=total,
        sorts=sorts,
        following=follows_enabled,
    )


async def list_tags(session: AsyncSession, *, name: str | None) -> TagList:
    key = None if name is None else _wanted_key(name)
    rows = await repositories.count_published_tags(session, tag_key=key)
    return TagList(items=[TagCount(name=spelling, count=count) for spelling, count in rows])


async def list_months(session: AsyncSession) -> MonthList:
    rows = await repositories.count_published_months(session)
    return MonthList(items=[MonthCount(month=month, count=count) for month, count in rows])


def _link(row: Row[Post, str] | None) -> PostLink | None:
    if row is None:
        return None
    post, slug = row
    return PostLink(slug=slug, title=post.title, language=cast(Language, post.language))


async def _published(session: AsyncSession, slug: str) -> Row[Post, str, AuthorProfile | None]:
    """The published post that uses or once used `slug`, with its current slug."""
    # anything else cannot be stored, and PostgreSQL rejects NUL in a query parameter
    row = await repositories.find_published(session, slug) if SLUG.fullmatch(slug) else None
    if row is None:
        # the same answer for unknown, draft and unpublished, so none can be told apart
        raise NotFoundError("文章不存在", headers={"Cache-Control": "no-store"})
    return row


async def published_id(session: AsyncSession, slug: str) -> uuid.UUID:
    """For what is counted or kept about a post: not found just as reading the post is."""
    return (await _published(session, slug))[0].id


async def _counts(
    session: AsyncSession, post_id: uuid.UUID, *, with_views: bool, with_likes: bool
) -> tuple[int | None, int | None]:
    """The post's views and likes; None for one switched off, and for both if the read fails."""
    if not (with_views or with_likes):
        return None, None
    try:
        # a savepoint: a failed statement would otherwise abort the reads that follow
        async with session.begin_nested():
            row = await repositories.find_counts(
                session, post_id, with_views=with_views, with_likes=with_likes
            )
    except SQLAlchemyError as error:
        # the class only: the message holds the statement
        logger.warning("post counts could not be read error=%s", type(error).__name__)
        return None, None
    return row.views, row.likes


async def get_post(
    session: AsyncSession,
    slug: str,
    *,
    public_site_url: str,
    with_authors: bool,
    with_views: bool,
    with_likes: bool,
) -> PostDetail | str:
    """The published post at `slug`, or its current slug when `slug` is a former one."""
    post, current_slug, profile = await _published(session, slug)
    if current_slug != slug:
        return current_slug
    views, likes = await _counts(session, post.id, with_views=with_views, with_likes=with_likes)
    previous = await repositories.find_neighbour(session, post, newer=False)
    following = await repositories.find_neighbour(session, post, newer=True)
    author = _byline(post, profile, with_authors=with_authors)
    guest = post.user_id is not None
    return PostDetail(
        **_summary(post, slug, author, public_site_url).model_dump(),
        body_markdown=post.body_markdown,
        previous=_link(previous),
        next=_link(following),
        tags=post.tags,
        views=views,
        likes=likes,
        guest=guest,
        unsigned=author is None and (with_authors or guest),
    )

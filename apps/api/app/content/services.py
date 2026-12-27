from __future__ import annotations

from datetime import UTC

from sqlalchemy.ext.asyncio import AsyncSession

from app.content import repositories
from app.content.models import Post
from app.content.schemas import PostPage, PostSummary


def reading_minutes(body_markdown: str) -> int:
    return 1


def _summary(post: Post, slug: str, public_site_url: str) -> PostSummary:
    assert post.published_at  # the published_at_set constraint covers published posts
    return PostSummary(
        slug=slug,
        title=post.title,
        summary=post.summary,
        cover_image_url=None,
        url=f"{public_site_url}/posts/{slug}/",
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

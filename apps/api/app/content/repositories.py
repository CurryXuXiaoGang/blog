from __future__ import annotations

import uuid
from collections.abc import Mapping, Sequence
from datetime import datetime
from typing import cast

from sqlalchemy import (
    ColumnElement,
    Label,
    Row,
    Select,
    Text,
    exists,
    func,
    null,
    select,
    true,
    tuple_,
    update,
)
from sqlalchemy.dialects.postgresql import ARRAY, aggregate_order_by, insert
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import aliased

from app.content.authors.models import AuthorProfile
from app.content.follows.models import AuthorFollow
from app.content.interactions.models import PostLike, PostViewCount
from app.content.models import Language, Post, PostSlug, PostStatus, PostWorkingCopy
from app.content.review.models import PostReview
from app.content.schemas import SortKey
from app.core.db.ownership import owned_by, same_owner


def _published() -> Select[Post, str]:
    """Published posts, each with its current slug."""
    return (
        select(Post, PostSlug.slug)
        .join(PostSlug, (PostSlug.post_id == Post.id) & PostSlug.is_current)
        .where(Post.status == PostStatus.PUBLISHED)
    )


def _with_profile(
    statement: Select[Post, str],
) -> Select[Post, str, AuthorProfile | None]:
    """Each post also with its writer's profile, if there is one."""
    # NULL, the site owner, matches NULL; one profile per account, so no row is repeated
    joined = statement.add_columns(AuthorProfile).outerjoin(
        AuthorProfile, same_owner(Post.user_id, AuthorProfile.user_id)
    )
    return cast("Select[Post, str, AuthorProfile | None]", joined)


def _month() -> ColumnElement[str]:
    """The month of first publication as readers date it, YYYY-MM."""
    return func.to_char(func.timezone("Asia/Shanghai", Post.published_at), "YYYY-MM")


# aliased, or the subquery that reads a row's views would correlate to the joined table
_RANKED = aliased(PostViewCount)


def _browsed(
    tag_key: str | None,
    month: str | None,
    language: Language | None,
    author: str | None,
    sort: SortKey,
    followed_by: str | None,
) -> Select[Post, str]:
    statement = _published()
    if sort == "views":
        # the ranking leaves out what nobody has read
        statement = statement.join(_RANKED, (_RANKED.post_id == Post.id) & (_RANKED.views > 0))
    if tag_key is not None:
        statement = statement.where(Post.tag_keys.contains([tag_key]))
    if month is not None:
        statement = statement.where(_month() == month)
    if language is not None:
        statement = statement.where(Post.language == language)
    if author is not None:
        # EXISTS: comparing with a subquery would give an unknown handle the owner's NULL
        # aliased, or the list's own join of the table would capture it
        wanted = aliased(AuthorProfile)
        statement = statement.where(
            exists().where(
                wanted.handle == author,
                Post.user_id.is_not_distinct_from(wanted.user_id),
            )
        )
    if followed_by is not None:
        followed = aliased(AuthorProfile)
        theirs = (
            select(AuthorFollow.author_id)
            .join(followed, followed.id == AuthorFollow.author_id)
            .where(AuthorFollow.user_id == followed_by, same_owner(Post.user_id, followed.user_id))
        )
        statement = statement.where(theirs.exists())
    return statement


async def count_published(
    session: AsyncSession,
    *,
    tag_key: str | None = None,
    month: str | None = None,
    language: Language | None = None,
    author: str | None = None,
    sort: SortKey = "latest",
    followed_by: str | None = None,
) -> int:
    browsed = _browsed(tag_key, month, language, author, sort, followed_by)
    statement = select(func.count()).select_from(browsed.subquery())
    return (await session.execute(statement)).scalar_one()


def _views() -> ColumnElement[int]:
    """How many times the post of the row was read; one never read has no count yet."""
    counted = select(PostViewCount.views).where(PostViewCount.post_id == Post.id)
    return func.coalesce(counted.scalar_subquery(), 0)


def _likes() -> ColumnElement[int]:
    liked = select(func.count()).select_from(PostLike).where(PostLike.post_id == Post.id)
    return liked.scalar_subquery()


def _counts(
    *, with_views: bool, with_likes: bool
) -> tuple[Label[int] | Label[None], Label[int] | Label[None]]:
    """The `views` and `likes` of the row's post; one not asked for is NULL."""
    return (
        (_views() if with_views else null()).label("views"),
        (_likes() if with_likes else null()).label("likes"),
    )


async def find_counts(
    session: AsyncSession, post_id: uuid.UUID, *, with_views: bool, with_likes: bool
) -> Row[int | None, int | None]:
    columns = _counts(with_views=with_views, with_likes=with_likes)
    statement = select(*columns).select_from(Post).where(Post.id == post_id)
    return (await session.execute(statement)).one()


async def list_published(
    session: AsyncSession,
    *,
    offset: int,
    limit: int,
    tag_key: str | None = None,
    month: str | None = None,
    language: Language | None = None,
    author: str | None = None,
    with_views: bool,
    with_likes: bool,
    sort: SortKey = "latest",
    followed_by: str | None = None,
) -> Sequence[Row[Post, str, AuthorProfile | None, int | None, int | None]]:
    """A page of the list; a number not asked for is NULL, and nothing is read for it."""
    browsed = _browsed(tag_key, month, language, author, sort, followed_by)
    first: tuple[ColumnElement[int], ...] = ()
    if sort == "likes":
        liked = select(PostLike.post_id, func.count().label("n")).group_by(PostLike.post_id)
        counts = liked.subquery()
        browsed = browsed.outerjoin(counts, counts.c.post_id == Post.id)
        first = (func.coalesce(counts.c.n, 0).desc(),)
    elif sort == "views":
        first = (_RANKED.views.desc(),)
    order: tuple[
        ColumnElement[int] | ColumnElement[datetime | None] | ColumnElement[uuid.UUID], ...
    ]
    order = (*first, Post.published_at.desc(), Post.id.desc())
    # the page's ids first: counted in the same query, every skipped post is counted as well
    position = func.row_number().over(order_by=order).label("position")
    page = (
        browsed.with_only_columns(Post.id, position)
        .order_by(*order)
        .offset(offset)
        .limit(limit)
        .subquery()
    )
    statement = (
        _with_profile(_published().join(page, page.c.id == Post.id))
        .add_columns(*_counts(with_views=with_views, with_likes=with_likes))
        .order_by(page.c.position)
    )
    rows = (await session.execute(statement)).all()
    return cast("Sequence[Row[Post, str, AuthorProfile | None, int | None, int | None]]", rows)


async def count_published_tags(
    session: AsyncSession, *, tag_key: str | None = None
) -> Sequence[Row[str, int]]:
    """Each tag of the published posts, or only `tag_key`, as the newest of them spells it,
    with how many carry it: most first, then by key."""
    tag = func.unnest(Post.tag_keys, Post.tags).table_valued("key", "name").render_derived()
    spellings = func.array_agg(
        aggregate_order_by(tag.c.name, Post.published_at.desc(), Post.id.desc()), type_=ARRAY(Text)
    )
    statement = (
        _published()
        .join(tag, true())
        .with_only_columns(spellings[1], func.count())
        .group_by(tag.c.key)
        # by code point, whatever the database's locale
        .order_by(func.count().desc(), tag.c.key.collate("C"))
    )
    if tag_key is not None:
        statement = statement.where(tag.c.key == tag_key)
    return (await session.execute(statement)).all()


async def count_published_months(session: AsyncSession) -> Sequence[Row[str, int]]:
    """The months that have published posts, newest first."""
    # named in a subquery first, so that grouping repeats no bound parameter
    months = _published().with_only_columns(_month().label("month")).subquery()
    statement = (
        select(months.c.month, func.count())
        .group_by(months.c.month)
        .order_by(months.c.month.desc())
    )
    return (await session.execute(statement)).all()


async def find_published(
    session: AsyncSession, slug: str
) -> Row[Post, str, AuthorProfile | None] | None:
    """The published post that uses or once used `slug`, with its current slug."""
    requested = aliased(PostSlug)
    statement = (
        _with_profile(_published())
        .join(requested, requested.post_id == Post.id)
        .where(requested.slug == slug)
    )
    return (await session.execute(statement)).one_or_none()


async def find_neighbour(
    session: AsyncSession, post: Post, *, newer: bool
) -> Row[Post, str] | None:
    """The published post right after (`newer`) or right before `post` in publication order."""
    key = tuple_(Post.published_at, Post.id)
    here = (post.published_at, post.id)
    statement = _published()
    if newer:
        statement = statement.where(key > here).order_by(Post.published_at, Post.id)
    else:
        statement = statement.where(key < here).order_by(Post.published_at.desc(), Post.id.desc())
    return (await session.execute(statement.limit(1))).one_or_none()


async def list_published_versions(
    session: AsyncSession,
) -> Sequence[
    Row[
        uuid.UUID,
        datetime,
        datetime | None,
        str,
        list[str],
        str,
        str | None,
        str | None,
        str | None,
    ]
]:
    """What search needs to tell which published posts are new to it, newest first, with the
    tags they are matched by and their language: an update of either alone leaves `updated_at`
    as it was. Each with its owner, and its writer's pen name and handle, both None without a
    profile: a profile changes, and a writer leaves, without any of the posts doing so."""
    statement = (
        _published()
        .with_only_columns(
            Post.id,
            Post.updated_at,
            Post.published_at,
            PostSlug.slug,
            Post.tag_keys,
            Post.language,
            Post.user_id,
            AuthorProfile.name,
            AuthorProfile.handle,
        )
        .outerjoin(AuthorProfile, same_owner(Post.user_id, AuthorProfile.user_id))
        .order_by(Post.published_at.desc(), Post.id.desc())
    )
    return (await session.execute(statement)).all()


async def list_published_addresses(
    session: AsyncSession,
) -> Sequence[Row[str, datetime, str | None]]:
    """The current slug, last update and author's handle of every published post, newest first."""
    statement = (
        _published()
        .with_only_columns(PostSlug.slug, Post.updated_at, AuthorProfile.handle)
        .outerjoin(AuthorProfile, same_owner(Post.user_id, AuthorProfile.user_id))
        .order_by(Post.published_at.desc(), Post.id.desc())
    )
    return (await session.execute(statement)).all()


async def list_feed_entries(
    session: AsyncSession, *, limit: int
) -> Sequence[
    Row[uuid.UUID, str, str, str, str, datetime | None, datetime, str | None, str | None]
]:
    """What the feed shows of the newest `limit` published posts, newest first."""
    statement = (
        _published()
        .with_only_columns(
            Post.id,
            PostSlug.slug,
            Post.title,
            Post.summary,
            Post.language,
            Post.published_at,
            Post.updated_at,
            Post.user_id,
            AuthorProfile.name,
        )
        .outerjoin(AuthorProfile, same_owner(Post.user_id, AuthorProfile.user_id))
        .order_by(Post.published_at.desc(), Post.id.desc())
        .limit(limit)
    )
    return (await session.execute(statement)).all()


async def list_contents(
    session: AsyncSession, ids: Sequence[uuid.UUID]
) -> Sequence[Row[uuid.UUID, str, str, str]]:
    """The content of those of `ids` that are published now, in no particular order."""
    statement = select(Post.id, Post.title, Post.summary, Post.body_markdown).where(
        Post.id.in_(ids), Post.status == PostStatus.PUBLISHED
    )
    return (await session.execute(statement)).all()


# The authoring side: working copies, each with its post and current slug once published.
# `owner_id` has no default, so that no query can forget whose rows it may see (None: the owner).


def _with_public() -> Select[PostWorkingCopy, Post | None, str | None, PostReview | None]:
    return (
        select(PostWorkingCopy, Post, PostSlug.slug, PostReview)
        .outerjoin(Post, Post.id == PostWorkingCopy.id)
        .outerjoin(PostSlug, (PostSlug.post_id == PostWorkingCopy.id) & PostSlug.is_current)
        .outerjoin(PostReview, PostReview.post_id == PostWorkingCopy.id)
    )


async def count_working_copies(session: AsyncSession, *, owner_id: str | None) -> int:
    statement = (
        select(func.count())
        .select_from(PostWorkingCopy)
        .where(owned_by(PostWorkingCopy.user_id, owner_id), PostWorkingCopy.deleted_at.is_(None))
    )
    return (await session.execute(statement)).scalar_one()


async def count_drafts(session: AsyncSession, *, owner_id: str | None) -> int:
    """Working copies that are not deleted and were never published."""
    statement = (
        select(func.count())
        .select_from(PostWorkingCopy)
        .outerjoin(Post, Post.id == PostWorkingCopy.id)
        .where(
            owned_by(PostWorkingCopy.user_id, owner_id),
            PostWorkingCopy.deleted_at.is_(None),
            Post.id.is_(None),
        )
    )
    return (await session.execute(statement)).scalar_one()


async def count_created_drafts_since(
    session: AsyncSession, since: datetime, *, owner_id: str | None
) -> int:
    """Working copies made at `since` or later, whether or not they are deleted or published."""
    statement = (
        select(func.count())
        .select_from(PostWorkingCopy)
        .where(owned_by(PostWorkingCopy.user_id, owner_id), PostWorkingCopy.created_at >= since)
    )
    return (await session.execute(statement)).scalar_one()


async def list_working_copies(
    session: AsyncSession, *, owner_id: str | None, offset: int, limit: int
) -> Sequence[Row[PostWorkingCopy, Post | None, str | None, PostReview | None]]:
    """Last saved first, deleted drafts left out."""
    statement = (
        _with_public()
        .where(owned_by(PostWorkingCopy.user_id, owner_id), PostWorkingCopy.deleted_at.is_(None))
        .order_by(PostWorkingCopy.updated_at.desc(), PostWorkingCopy.id)
        .offset(offset)
        .limit(limit)
    )
    return (await session.execute(statement)).all()


async def list_draft_addresses(
    session: AsyncSession, *, owner_id: str | None
) -> Sequence[Row[uuid.UUID, str]]:
    """Id and address, as typed, of every working copy that is not deleted."""
    statement = select(PostWorkingCopy.id, PostWorkingCopy.slug).where(
        owned_by(PostWorkingCopy.user_id, owner_id), PostWorkingCopy.deleted_at.is_(None)
    )
    return (await session.execute(statement)).all()


async def list_used_tags(
    session: AsyncSession, *, owner_id: str | None
) -> Sequence[Row[list[str], list[str] | None, str | None, datetime | None]]:
    """The tags of every post that is not deleted, last saved first: the working copy's as
    `tags`, and what was published as `public_tags`, `status` and `published_at`."""
    statement = (
        select(
            PostWorkingCopy.tags,
            Post.tags.label("public_tags"),
            Post.status,
            Post.published_at,
        )
        .outerjoin(Post, Post.id == PostWorkingCopy.id)
        .where(owned_by(PostWorkingCopy.user_id, owner_id), PostWorkingCopy.deleted_at.is_(None))
        .order_by(PostWorkingCopy.updated_at.desc(), PostWorkingCopy.id)
    )
    return (await session.execute(statement)).all()


async def find_working_copy(
    session: AsyncSession, post_id: uuid.UUID, *, owner_id: str | None
) -> Row[PostWorkingCopy, Post | None, str | None, PostReview | None] | None:
    """Also finds a deleted draft; the caller decides what that means."""
    statement = _with_public().where(
        PostWorkingCopy.id == post_id, owned_by(PostWorkingCopy.user_id, owner_id)
    )
    return (await session.execute(statement)).one_or_none()


async def lock_working_copy(
    session: AsyncSession,
    post_id: uuid.UUID,
    *,
    owner_id: str | None,
    include_deleted: bool = False,
) -> PostWorkingCopy | None:
    """The working copy, locked until the transaction ends, so that writers take turns."""
    statement = (
        select(PostWorkingCopy)
        .where(PostWorkingCopy.id == post_id, owned_by(PostWorkingCopy.user_id, owner_id))
        .with_for_update()
    )
    if not include_deleted:
        statement = statement.where(PostWorkingCopy.deleted_at.is_(None))
    # what was committed while waiting for the lock, not what this session read before
    statement = statement.execution_options(populate_existing=True)
    return (await session.execute(statement)).scalar_one_or_none()


async def post_exists(session: AsyncSession, post_id: uuid.UUID) -> bool:
    statement = select(Post.id).where(Post.id == post_id)
    return (await session.execute(statement)).first() is not None


async def working_copy_exists(session: AsyncSession, post_id: uuid.UUID) -> bool:
    """Whoever's it is, deleted or not: only says that the id is taken."""
    statement = select(PostWorkingCopy.id).where(PostWorkingCopy.id == post_id)
    return (await session.execute(statement)).first() is not None


async def insert_working_copy(
    session: AsyncSession,
    post_id: uuid.UUID,
    content: Mapping[str, object],
    *,
    owner_id: str | None,
) -> bool:
    """False when the id already has a working copy, which is left as it is."""
    statement = (
        insert(PostWorkingCopy)
        # None says nothing about a column, which then takes its default
        .values(
            id=post_id,
            user_id=owner_id,
            **{name: v for name, v in content.items() if v is not None},
        )
        .on_conflict_do_nothing(index_elements=[PostWorkingCopy.id])
        .returning(PostWorkingCopy.id)
    )
    return (await session.execute(statement)).first() is not None


async def find_slug_owner(session: AsyncSession, slug: str) -> uuid.UUID | None:
    """The post that uses or once used `slug`."""
    statement = select(PostSlug.post_id).where(PostSlug.slug == slug)
    return (await session.execute(statement)).scalar_one_or_none()


async def insert_post(session: AsyncSession, post_id: uuid.UUID, **content: object) -> None:
    """The first publication of a working copy: published, and both times are now."""
    session.add(
        Post(
            id=post_id,
            **content,
            status=PostStatus.PUBLISHED,
            published_at=func.now(),
            updated_at=func.now(),
        )
    )
    await session.flush()


async def update_post(
    session: AsyncSession,
    post_id: uuid.UUID,
    *,
    touch_updated_at: bool,
    **values: object,
) -> None:
    """Write the public content; `updated_at` moves only when readers see something new."""
    statement = (
        update(Post)
        .where(Post.id == post_id)
        .values(
            **values,
            # set once: a row that already has it keeps it
            published_at=func.coalesce(Post.published_at, func.now()),
            # naming the column keeps its onupdate from refreshing it
            updated_at=func.now() if touch_updated_at else Post.updated_at,
        )
    )
    await session.execute(statement)


async def set_current_slug(session: AsyncSession, post_id: uuid.UUID, slug: str) -> None:
    """Make `slug` the post's only current one; a slug it used before is taken up again."""
    # demoted first: a post can have only one current slug at any moment
    await session.execute(
        update(PostSlug)
        .where(PostSlug.post_id == post_id, PostSlug.is_current)
        .values(is_current=False)
    )
    reused = await session.execute(
        update(PostSlug)
        .where(PostSlug.post_id == post_id, PostSlug.slug == slug)
        .values(is_current=True)
        .returning(PostSlug.slug)
    )
    if reused.first() is None:
        await session.execute(insert(PostSlug).values(slug=slug, post_id=post_id, is_current=True))


def is_slug_conflict(error: IntegrityError) -> bool:
    """Whether another post got the slug first; no other integrity error means that."""
    diagnostics = getattr(error.orig, "diag", None)
    return getattr(diagnostics, "constraint_name", None) == "pk_post_slugs"

"""What the author reads and writes: the working copy, seen next to what readers see."""

from __future__ import annotations

import logging
import re
import uuid
from collections import Counter
from collections.abc import AsyncGenerator, Callable
from contextlib import asynccontextmanager
from datetime import UTC, datetime
from typing import cast

from sqlalchemy import Row, func
from sqlalchemy.exc import DBAPIError, IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.content import repositories, services
from app.content.admin_schemas import (
    AdminPost,
    AdminPostPage,
    AdminPostSummary,
    AdminQuota,
    AdminTags,
    CreateInput,
    PostInput,
    SaveInput,
)
from app.content.authors import service as authors
from app.content.media import repositories as media_repositories
from app.content.media.service import (
    RECOVERY,
    local_media_addresses,
    media_url,
    mentioned_media_ids,
)
from app.content.models import Language, Post, PostStatus, PostWorkingCopy
from app.content.review import repositories as review_repositories
from app.content.review.models import PostReview
from app.content.review.schemas import OwnReview, ReviewState
from app.content.tags import clean_name, clean_tags
from app.core.db.repositories import waited_too_long
from app.core.errors import (
    ConflictError,
    ForbiddenError,
    GoneError,
    NotFoundError,
    TooManyRequestsError,
    UnauthorizedError,
    ValidationFailed,
)
from app.core.quota import KeyedWindowCounter, day_start, lock_quota, seconds_to_next_day
from app.core.quota.limits import limits_for
from app.core.schemas import CurrentVersion, FieldError
from app.core.writers import KEPT_OWNER, hold_membership, lock_member

# A single line has no break and no control character. The body is kept as it was typed or pasted,
# refusing only what cannot be stored: the database cannot hold NUL, and a lone surrogate cannot be
# encoded at all.
_NOT_IN_A_LINE = re.compile(r"[\x00-\x1f\x7f-\x9f\u2028\u2029\ud800-\udfff]")
NOT_IN_A_BODY = re.compile(r"[\x00\ud800-\udfff]")
# attribute, name in the API, most code points, what it must not contain
_LIMITS = (
    ("slug", "slug", 200, _NOT_IN_A_LINE),
    ("title", "title", 120, _NOT_IN_A_LINE),
    ("summary", "summary", 300, _NOT_IN_A_LINE),
    ("body_markdown", "bodyMarkdown", 100_000, NOT_IN_A_BODY),
)
_MOST_TAGS = 5
_LONGEST_TAG = 30
# as sent, before runs of space are joined
_LONGEST_TYPED_TAG = 150

logger = logging.getLogger(__name__)


def _tags_error(tags: list[str]) -> FieldError | None:
    if len(tags) > _MOST_TAGS:
        message = f"最多 {_MOST_TAGS} 个标签"
        return FieldError(field="tags", code="too_many", message=message)
    for tag in tags:
        if _NOT_IN_A_LINE.search(tag):
            return FieldError(field="tags", code="invalid_format", message="含有不允许的字符")
        if len(tag) > _LONGEST_TYPED_TAG or len(clean_name(tag)) > _LONGEST_TAG:
            message = f"最多 {_LONGEST_TAG} 个字符"
            return FieldError(field="tags", code="too_long", message=message)
    return None


def check_fields(data: PostInput) -> None:
    """What every save must satisfy; half-written content passes."""
    errors: list[dict[str, str]] = []
    for attribute, field, limit, forbidden in _LIMITS:
        value: str = getattr(data, attribute)
        if len(value) > limit:
            error = FieldError(field=field, code="too_long", message=f"最多 {limit} 个字符")
        elif forbidden.search(value):
            error = FieldError(field=field, code="invalid_format", message="含有不允许的字符")
        else:
            continue
        errors.append(error.model_dump())
    if data.tags is not None and (refused := _tags_error(data.tags)):
        errors.append(refused.model_dump())
    if errors:
        raise ValidationFailed(errors)


def _status(post: Post | None) -> PostStatus:
    return PostStatus(post.status) if post else PostStatus.DRAFT


def check_version(copy: PostWorkingCopy, version: int, status: PostStatus) -> None:
    """Refuse a write made from anything but the current version."""
    if version == copy.version:
        return
    current = CurrentVersion(
        version=copy.version, saved_at=copy.updated_at.astimezone(UTC), status=status
    )
    raise ConflictError(
        "内容已在别处修改",
        extra={
            "code": "version_conflict",
            "current": current.model_dump(mode="json", by_alias=True),
        },
    )


def post_not_found() -> NotFoundError:
    return NotFoundError("文章不存在", extra={"code": "not_found"})


def _not_published(message: str) -> ConflictError:
    return ConflictError(message, extra={"code": "not_published"})


def _missing_image() -> ValidationFailed:
    message = "正文里有没传上去或已删除的图片"
    error = FieldError(field="bodyMarkdown", code="missing_image", message=message)
    return ValidationFailed([error.model_dump()])


def _own_review(review: PostReview | None) -> OwnReview | None:
    if review is None:
        return None
    return OwnReview(
        state=cast(ReviewState, review.state),  # the column's check allows nothing else
        submitted_at=review.submitted_at.astimezone(UTC),
        reason=review.reason,
    )


def as_published(copy: PostWorkingCopy) -> dict[str, str]:
    """What publishing this working copy would show: short fields trimmed, the body as it is."""
    return {
        "slug": copy.slug.strip(),
        "title": copy.title.strip(),
        "summary": copy.summary.strip(),
        "body_markdown": copy.body_markdown,
    }


def _content_changed(copy: PostWorkingCopy, post: Post, public_slug: str | None) -> bool:
    """Whether publishing would change the address or the text: what moves the update time."""
    public = {
        "slug": public_slug,
        "title": post.title,
        "summary": post.summary,
        "body_markdown": post.body_markdown,
    }
    return as_published(copy) != public


def _has_unpublished_changes(copy: PostWorkingCopy, post: Post, public_slug: str | None) -> bool:
    return (
        _content_changed(copy, post, public_slug)
        or clean_tags(copy.tags)[0] != post.tags
        or copy.language != post.language
    )


def check_publishable(content: dict[str, str]) -> None:
    """What readers may be shown: nothing blank, and an address that can be linked."""
    errors: list[dict[str, str]] = []
    for attribute, field, _, _ in _LIMITS:
        value = content[attribute]
        # the body is written as it is, so only here is it looked at without its outer space
        if not value.strip():
            error = FieldError(field=field, code="required", message="发布前必须填写")
        elif attribute == "slug" and not services.SLUG.fullmatch(value):
            message = "只能用小写字母、数字和连字符，最多 100 个字符"
            error = FieldError(field=field, code="invalid_format", message=message)
        else:
            continue
        errors.append(error.model_dump())
    if errors:
        raise ValidationFailed(errors)


def is_untouched_channel_draft(copy: PostWorkingCopy, post: Post | None) -> bool:
    """Stored from a package and never changed nor published since.

    A package's draft has an id made from its content (version 5); the writing page makes random
    ones. Saving a change, publishing and unpublishing each raise the version.
    """
    return copy.id.version == 5 and copy.version == 1 and post is None


DRAFT_CHANGED = "这个地址的草稿改过或是手写的，没有覆盖"


REVIEW_GONE = "这次提交已经不在等待审核"


def review_gone() -> ConflictError:
    """The site owner decides on a submission that no longer waits, whatever ended it."""
    return ConflictError(REVIEW_GONE, extra={"code": "review_gone"})


_LONGEST_REASON = 500
_RETRY_SECONDS = 5


def clean_reason(typed: str) -> str:
    """The reason as the writer will read it: lines and all, without the space around it."""
    reason = typed.strip()
    if not reason:
        error = FieldError(field="reason", code="required", message="此项必填")
    elif len(reason) > _LONGEST_REASON:
        message = f"最多 {_LONGEST_REASON} 个字符"
        error = FieldError(field="reason", code="too_long", message=message)
    elif NOT_IN_A_BODY.search(reason):
        error = FieldError(field="reason", code="invalid_format", message="含有不允许的字符")
    else:
        return reason
    raise ValidationFailed([error.model_dump()])


def try_again(message: str, code: str) -> TooManyRequestsError:
    # 429 and not 503: a limit that was set, not a fault for the alarm on 5xx to count
    return TooManyRequestsError(message, _RETRY_SECONDS, extra={"code": code})


@asynccontextmanager
async def unless_writer_leaving(session: AsyncSession) -> AsyncGenerator[None]:
    """Around the site owner's taking of a writer's lock, when lock waits are limited. Writes
    share that lock, so only leaving or a deletion notice is waited for."""
    try:
        yield
    except DBAPIError as error:
        if not waited_too_long(error):
            raise
        await session.rollback()
        raise try_again("这位作者正在退出或注销，请稍后再试", "writer_leaving") from None


def _id_in_use() -> ConflictError:
    return ConflictError("该编号已被使用", extra={"code": "id_in_use"})


def _slug_taken() -> ValidationFailed:
    error = FieldError(field="slug", code="slug_taken", message="这个地址已被使用")
    return ValidationFailed([error.model_dump()], code="slug_taken")


class AdminService:
    def __init__(
        self,
        session: AsyncSession,
        *,
        public_site_url: str,
        owner_id: str | None,
        clock: Callable[[], datetime],
    ) -> None:
        self.session = session
        self.clock = clock
        self.public_site_url = public_site_url
        # whose posts this reads and writes; None is the site owner
        self.owner_id = owner_id

    def _summary(
        self,
        copy: PostWorkingCopy,
        post: Post | None,
        public_slug: str | None,
        review: PostReview | None,
    ) -> AdminPostSummary:
        status = _status(post)
        return AdminPostSummary(
            id=copy.id,
            status=status,
            version=copy.version,
            slug=copy.slug,
            title=copy.title,
            summary=copy.summary,
            tags=copy.tags,
            language=cast(Language, copy.language),  # the column's check allows nothing else
            has_unpublished_changes=post is not None
            and _has_unpublished_changes(copy, post, public_slug),
            published_at=post.published_at.astimezone(UTC) if post and post.published_at else None,
            public_updated_at=post.updated_at.astimezone(UTC) if post else None,
            public_slug=public_slug,
            public_url=services.public_url(self.public_site_url, public_slug)
            if status == PostStatus.PUBLISHED and public_slug
            else None,
            created_at=copy.created_at.astimezone(UTC),
            saved_at=copy.updated_at.astimezone(UTC),
            review=_own_review(review),
        )

    def to_admin_post(
        self,
        copy: PostWorkingCopy,
        post: Post | None,
        public_slug: str | None,
        review: PostReview | None,
    ) -> AdminPost:
        return AdminPost(
            **self._summary(copy, post, public_slug, review).model_dump(),
            body_markdown=copy.body_markdown,
            reading_minutes=services.reading_minutes(copy.body_markdown),
        )

    async def list_posts(self, *, page: int, page_size: int) -> AdminPostPage:
        total = await repositories.count_working_copies(self.session, owner_id=self.owner_id)
        offset = (page - 1) * page_size
        # past the end there is nothing to fetch, and a huge page would overflow the database offset
        rows = (
            await repositories.list_working_copies(
                self.session, owner_id=self.owner_id, offset=offset, limit=page_size
            )
            if offset < total
            else []
        )
        return AdminPostPage(
            items=[self._summary(*row) for row in rows],
            page=page,
            page_size=page_size,
            total=total,
        )

    async def quota(self) -> AdminQuota:
        """The writer's own usage, counted as the limits count it."""
        is_owner = self.owner_id is None
        limits = limits_for(is_owner=is_owner)
        now = self.clock()
        return AdminQuota(
            is_owner=is_owner,
            image_bytes=await media_repositories.stored_bytes(
                self.session, deleted_after=now - RECOVERY, owner_id=self.owner_id
            ),
            image_bytes_limit=limits.image_bytes,
            uploads_today=await media_repositories.count_created_since(
                self.session, day_start(now), owner_id=self.owner_id
            ),
            uploads_limit=limits.daily_images,
            drafts=await repositories.count_drafts(self.session, owner_id=self.owner_id),
            drafts_limit=limits.drafts,
            pending_reviews=await review_repositories.count_pending(
                self.session, owner_id=self.owner_id
            ),
            pending_reviews_limit=limits.pending_reviews,
        )

    async def used_tags(self) -> AdminTags:
        """Every tag of a post that is not deleted, the one on the most posts first."""
        rows = await repositories.list_used_tags(self.session, owner_id=self.owner_id)
        names: dict[str, str] = {}
        # a tag is written as readers see it on the newest publication that has it ...
        public = [row for row in rows if row.status == PostStatus.PUBLISHED]
        for row in sorted(public, key=lambda row: row.published_at, reverse=True):
            for name, key in zip(*clean_tags(row.public_tags), strict=True):
                names.setdefault(key, name)
        # ... and one no reader sees, as it was saved last
        posts: Counter[str] = Counter()
        for row in rows:
            for name, key in zip(*clean_tags([*row.tags, *(row.public_tags or [])]), strict=True):
                names.setdefault(key, name)
                posts[key] += 1
        ordered = sorted(posts, key=lambda key: (-posts[key], key))
        return AdminTags(items=[names[key] for key in ordered])

    async def get(self, post_id: uuid.UUID) -> AdminPost:
        row = await self._find(post_id)
        if row is None or row[0].deleted_at:
            raise post_not_found()
        return self.to_admin_post(*row)

    async def create(self, data: CreateInput) -> tuple[AdminPost, bool]:
        """The post with this id, and whether this call is the one that created it."""
        check_fields(data)
        await hold_membership(self.session, self.owner_id)
        now = None
        if self.owner_id is not None:
            # held until the commit, so that two new drafts cannot both take the last place
            await lock_quota(self.session, f"posts:{self.owner_id}")
            # only now: the draft carries the time its day is counted by (update-guest-limits D7)
            now = self.clock()
        # posts before working copies: a post published in between has its copy by then
        if await repositories.post_exists(self.session, data.id) and not await self._find(data.id):
            raise _id_in_use()
        created = await self._insert(data, now=now)
        if created and now is not None:
            await self._check_draft_limits(now)
        await self.session.commit()
        row = await self._find(data.id)
        # working copies are never removed, so this one is someone else's, deleted or not
        if row is None:
            raise _id_in_use()
        if row[0].deleted_at:
            raise GoneError("草稿已删除", extra={"code": "post_deleted"})
        return self.to_admin_post(*row), created

    async def _check_draft_limits(self, now: datetime) -> None:
        """Refuse, with nothing stored, the new draft that is one more than the writer may keep,
        or may make in a day.

        Asked after the insert, so that an id already in use never meets a limit (design D12).
        """
        limits = limits_for(is_owner=self.owner_id is None)
        limit = limits.drafts
        if (
            limit is not None
            and await repositories.count_drafts(self.session, owner_id=self.owner_id) > limit
        ):
            await self.session.rollback()
            raise ConflictError(
                f"草稿已达 {limit} 篇，删掉一些再建",
                extra={"code": "draft_limit", "params": {"limit": limit}},
            )
        limit = limits.daily_drafts
        if (
            limit is not None
            and await repositories.count_created_drafts_since(
                self.session, day_start(now), owner_id=self.owner_id
            )
            > limit
        ):
            await self.session.rollback()
            raise TooManyRequestsError(
                f"今天新建的草稿已达 {limit} 篇，明天 00:00 后恢复",
                seconds_to_next_day(now),
                extra={"code": "daily_draft_limit", "params": {"limit": limit}},
            )

    async def save(self, post_id: uuid.UUID, data: SaveInput) -> AdminPost:
        # gone comes first: a late save must not match the emptied content of a deleted draft
        if await self._lock_copy(post_id) is None:
            raise post_not_found()
        check_fields(data)
        row = await self._find(post_id)
        assert row  # locked above
        copy, post, public_slug, review = row
        # tags or a language left out are not among what is compared or written
        content = data.model_dump(exclude={"version"}, exclude_none=True)
        # the same content again succeeds, so a save whose response was lost can be resent
        if any(getattr(copy, name) != value for name, value in content.items()):
            review = await self._refuse_under_review(post_id)
            check_version(copy, data.version, _status(post))
            for name, value in content.items():
                setattr(copy, name, value)
            copy.version += 1
            await self.session.flush()
            await self.session.refresh(copy)
        # built before the commit releases the lock, so it shows this write and no later one
        saved = self.to_admin_post(copy, post, public_slug, review)
        await self.session.commit()
        return saved

    async def publish(self, post_id: uuid.UUID, version: int) -> AdminPost:
        """Show readers the working copy: the site owner's alone, whatever is switched on."""
        # before anything is looked up, so that the answer tells nothing about the post
        if self.owner_id is not None:
            raise ForbiddenError(
                "文章要先提交审核，通过后才公开", extra={"code": "review_required"}
            )
        # the lock makes publishes of one post take turns, so the loser sees a newer version
        copy, post, public_slug, review = await self._lock(post_id)
        check_version(copy, version, _status(post))
        return await self._publish_locked(copy, post, public_slug, review)

    async def publish_reviewed(
        self, post_id: uuid.UUID, *, submission_id: uuid.UUID, version: int, profile_seen: str
    ) -> AdminPost:
        """Show readers what the site owner approved, as this writer's post and under the profile
        read with it. A refusal commits nothing, and the submission goes on waiting."""
        copy, post, public_slug = await self.lock_submission(
            post_id, submission_id=submission_id, version=version
        )
        await self.check_reviewed_images(copy.body_markdown)
        # a second safeguard, should something ever delete a review without the locks (design D16)
        if not await review_repositories.delete_review(self.session, post_id):
            raise review_gone()
        assert self.owner_id  # the site owner's posts are never submitted
        await authors.accept_profile(self.session, self.owner_id, profile_seen)
        published = await self._publish_locked(copy, post, public_slug, None)
        # when readers already saw this very content, nothing has committed the deletion yet
        await self.session.commit()
        return published

    async def lock_submission(
        self, post_id: uuid.UUID, *, submission_id: uuid.UUID, version: int
    ) -> tuple[PostWorkingCopy, Post | None, str | None]:
        """The submission the site owner read, held as it was then until the commit: the working
        copy, its post and current slug. Whatever was read before the lock is judged again."""
        try:
            locked = await self._lock_copy(post_id, by_owner=True)
        except ForbiddenError, UnauthorizedError:
            # the writer has left, or the account is gone: the owner is told about the submission,
            # not about an account (design D16)
            raise review_gone() from None
        # not this writer's any more, or deleted
        if locked is None:
            raise review_gone()
        review = await review_repositories.lock_state(self.session, post_id)
        row = await self._find(post_id)
        assert row  # locked above
        copy, post, public_slug, _ = row
        if (
            review is None
            or review.state != "pending"
            or review.submission_id != submission_id
            # a second safeguard, should some write ever miss the lock (design D2)
            or not review.version == version == copy.version
        ):
            raise review_gone()
        return copy, post, public_slug

    async def _publish_locked(
        self,
        copy: PostWorkingCopy,
        post: Post | None,
        public_slug: str | None,
        review: PostReview | None,
    ) -> AdminPost:
        """Publish a working copy whose lock the caller holds, as a post of `owner_id`.

        Commits, and with it what the caller did in the same transaction. Only when readers already
        see this very content is nothing written and nothing committed: a caller that changed
        something itself commits then. A refusal leaves nothing committed.
        """
        post_id = copy.id
        content = as_published(copy)
        check_publishable(content)
        await self.check_images(content["body_markdown"])
        changed = post is None or _has_unpublished_changes(copy, post, public_slug)
        if post and post.status == PostStatus.PUBLISHED and not changed:
            return self.to_admin_post(copy, post, public_slug, review)
        content_changed = post is None or _content_changed(copy, post, public_slug)
        tags, tag_keys = clean_tags(copy.tags)
        slug = content.pop("slug")
        if await repositories.find_slug_owner(self.session, slug) not in (None, post_id):
            raise _slug_taken()
        try:
            if post is None:
                await repositories.insert_post(
                    self.session,
                    post_id,
                    **content,
                    tags=tags,
                    tag_keys=tag_keys,
                    language=copy.language,
                    user_id=self.owner_id,
                )
            else:
                await repositories.update_post(
                    self.session,
                    post_id,
                    # a first publication counts even if the row already held the content
                    touch_updated_at=content_changed or post.published_at is None,
                    **content,
                    tags=tags,
                    tag_keys=tag_keys,
                    language=copy.language,
                    status=PostStatus.PUBLISHED,
                )
            if slug != public_slug:
                await repositories.set_current_slug(self.session, post_id, slug)
        except IntegrityError as error:
            # another post took the slug after it was looked up; nothing of this publish stays
            await self.session.rollback()
            if repositories.is_slug_conflict(error):
                raise _slug_taken() from None
            raise
        return await self._commit_next_version(copy)

    async def unpublish(self, post_id: uuid.UUID, version: int) -> AdminPost:
        """Take the post away from readers; its content, times and addresses stay."""
        copy, post, _, _ = await self._lock(post_id)
        check_version(copy, version, _status(post))
        if post is None or post.status != PostStatus.PUBLISHED:
            raise _not_published("文章当前没有公开")
        review = await review_repositories.lock_state(self.session, post_id)
        # approving it later would make the post public again; a returned one cannot be approved,
        # and its reason still helps the writer (design D6)
        if review and review.state == "pending":
            await review_repositories.delete_review(self.session, post_id)
        await repositories.update_post(
            self.session, post_id, touch_updated_at=False, status=PostStatus.UNPUBLISHED
        )
        return await self._commit_next_version(copy)

    async def take_down(self, post_id: uuid.UUID, reason: str | None) -> bool:
        """The site owner ends the publication of a post of `owner_id`, who for a writer's post
        must be told why and has to be reviewed to be public again.

        False, with nothing changed and the transaction still open, when the working copy is not
        this writer's any more. The account is asked nothing: what the owner takes offline may be
        the post of somebody no longer listed (design D10).
        """
        writer = self.owner_id if self.owner_id != KEPT_OWNER else None
        if writer is not None:
            reason = clean_reason(reason or "")
            async with unless_writer_leaving(self.session):
                await lock_member(self.session, writer)
        copy = await repositories.lock_working_copy(self.session, post_id, owner_id=self.owner_id)
        if copy is None:
            return False
        row = await self._find(post_id)
        assert row  # locked above
        post = row[1]
        if post is None or post.status != PostStatus.PUBLISHED:
            raise _not_published("文章当前没有公开")
        if writer is not None:
            assert reason is not None  # cleaned above
            await review_repositories.put_returned(
                self.session,
                post_id,
                user_id=writer,
                reason=reason,
                version=copy.version + 1,  # the one the writer sees from the commit on
                now=self.clock(),
            )
        await repositories.update_post(
            self.session, post_id, touch_updated_at=False, status=PostStatus.UNPUBLISHED
        )
        await self._commit_next_version(copy)
        return True

    async def submit(
        self, post_id: uuid.UUID, version: int, *, rate: KeyedWindowCounter
    ) -> AdminPost:
        """Hand the working copy to the site owner; what readers see does not change."""
        # This holds the writer's list row first, which is enough for leaving and for a deletion
        # notice to take the review along. The account's lock must not be asked for after it: a
        # notice takes the two the other way round (design D16).
        copy, post, public_slug, _ = await self._lock(post_id)
        check_version(copy, version, _status(post))
        if self.owner_id is None:
            raise ConflictError("站长的文章直接发布，不用审核", extra={"code": "owner_publishes"})
        # one taken down has to be reviewed to be public again, changed or not
        if (
            post
            and post.status == PostStatus.PUBLISHED
            and not _has_unpublished_changes(copy, post, public_slug)
        ):
            raise ConflictError("没有需要审核的修改", extra={"code": "nothing_to_review"})
        content = as_published(copy)
        check_publishable(content)
        await self.check_reviewed_images(content["body_markdown"])
        if await repositories.find_slug_owner(self.session, content["slug"]) not in (None, post_id):
            raise _slug_taken()
        # makes one writer's submissions take turns, so that two cannot both take the last place;
        # after the copy's lock and before the review's (design D16)
        await lock_quota(self.session, f"posts:{self.owner_id}")
        review = await review_repositories.lock_state(self.session, post_id)
        # whoever lost the response of the first submission may send it again
        if review and review.state == "pending":
            return self.to_admin_post(copy, post, public_slug, review)
        await self._check_pending_limit()
        now = self.clock()
        review = await review_repositories.put_pending(
            self.session,
            post_id,
            user_id=self.owner_id,
            submission_id=uuid.uuid4(),
            version=copy.version,
            submitted_at=now,
        )
        # built before the commit releases the lock, so it shows this write and no later one
        submitted = self.to_admin_post(copy, post, public_slug, review)
        # last, so that a submission refused for any other reason is not counted; but before the
        # commit, which lets this writer's next submission go on
        if seconds := rate.take(self.owner_id, now):
            await self.session.rollback()
            raise TooManyRequestsError(
                f"24 小时内最多提交 {rate.limit} 次，从第一次提交算起满 24 小时后恢复",
                seconds,
                extra={"code": "submit_limit", "params": {"limit": rate.limit}},
            )
        try:
            await self.session.commit()
        except BaseException:
            rate.give_back(self.owner_id, now)  # only what was stored counts (design D9)
            raise
        # an alarm matches these exact words: nothing may be added to them (design D12)
        logger.info("review_submitted")
        return submitted

    async def _check_pending_limit(self) -> None:
        """Refuse the submission that is one more than may wait for the site owner at a time."""
        limit = limits_for(is_owner=self.owner_id is None).pending_reviews
        if limit is None:
            return
        if await review_repositories.count_pending(self.session, owner_id=self.owner_id) >= limit:
            raise ConflictError(
                f"最多同时有 {limit} 篇等待审核",
                extra={"code": "pending_limit", "params": {"limit": limit}},
            )

    async def withdraw(self, post_id: uuid.UUID, version: int) -> AdminPost:
        """Take back a submission the site owner has not decided on."""
        copy, post, public_slug, _ = await self._lock(post_id)
        check_version(copy, version, _status(post))
        review = await review_repositories.lock_state(self.session, post_id)
        if review is None or review.state != "pending":
            raise ConflictError("文章不在等待审核", extra={"code": "not_under_review"})
        await review_repositories.delete_review(self.session, post_id)
        withdrawn = self.to_admin_post(copy, post, public_slug, None)
        await self.session.commit()
        return withdrawn

    async def discard(self, post_id: uuid.UUID, version: int) -> AdminPost:
        """Bring the working copy back to what was last published; readers see no change."""
        copy, post, public_slug, _ = await self._lock(post_id)
        await self._refuse_under_review(post_id)
        check_version(copy, version, _status(post))
        if post is None or post.status == PostStatus.DRAFT:
            raise _not_published("文章还没有发布过")
        # what the owner asked to change is gone, and the reason with it (design D11)
        await review_repositories.delete_review(self.session, post_id)
        # nothing to throw away, outer space aside: the version another device holds stays good
        if not _has_unpublished_changes(copy, post, public_slug):
            unchanged = self.to_admin_post(copy, post, public_slug, None)
            await self.session.commit()
            return unchanged
        # only a post written to the database directly has no current slug
        copy.slug = public_slug or ""
        copy.title = post.title
        copy.summary = post.summary
        copy.body_markdown = post.body_markdown
        copy.tags = list(post.tags)
        copy.language = post.language
        return await self._commit_next_version(copy)

    async def delete_draft(self, post_id: uuid.UUID, version: int) -> None:
        """Empty a draft that was never published and mark it deleted; the row stays for good."""
        copy = await self._lock_copy(post_id, include_deleted=True)
        if copy is None:
            raise post_not_found()
        # already gone: whoever lost the response of the first delete may send it again
        if copy.deleted_at:
            return
        await self._refuse_under_review(post_id)
        if await repositories.post_exists(self.session, post_id):
            raise ConflictError("发布过的文章不能删除，只能下线", extra={"code": "not_draft"})
        check_version(copy, version, PostStatus.DRAFT)
        await review_repositories.delete_review(self.session, post_id)
        self._empty(copy)
        await self.session.commit()

    async def replace_drafts(self, data: CreateInput, old_ids: set[uuid.UUID]) -> bool:
        """Delete the drafts `data` takes the place of and store it, in one commit.

        They are `old_ids` and whatever is at its address now. Unless every one still there is an
        untouched channel draft, raises ConflictError `draft_changed`. False, with nothing changed,
        when the id of `data` already has a working copy.
        """
        check_fields(data)
        # here too: with nothing to replace, no working copy is locked before the insert
        await hold_membership(self.session, self.owner_id)
        rows = await repositories.list_draft_addresses(self.session, owner_id=self.owner_id)
        address = data.slug.strip()
        wanted = old_ids | {row.id for row in rows if row.slug.strip() == address}
        old = []
        # one order for everyone who locks several; the row of the new draft is never emptied
        for post_id in sorted(wanted - {data.id}):
            copy = await self._lock_copy(post_id)
            if copy is None:  # deleted: nothing of it is left to keep or to replace
                continue
            # read only now that the lock is held, so a publication before it is seen
            row = await self._find(post_id)
            assert row  # locked above
            if not is_untouched_channel_draft(copy, row[1]):
                raise ConflictError(DRAFT_CHANGED, extra={"code": "draft_changed"})
            old.append(copy)
        for copy in old:
            self._empty(copy)
        if not await self._insert(data):
            await self.session.rollback()
            return False
        await self.session.commit()
        return True

    def _empty(self, copy: PostWorkingCopy) -> None:
        """Delete a draft as of the commit; the row stays for good."""
        copy.deleted_at = func.now()
        copy.slug = copy.title = copy.summary = copy.body_markdown = ""
        copy.tags = []
        copy.language = "zh"

    async def check_images(self, body: str) -> None:
        """Readers must not be shown a picture that never arrived, has been deleted or is another
        writer's."""
        wanted = local_media_addresses(body)
        if not wanted:
            return
        found = await media_repositories.find_in_use(
            self.session, set(wanted.values()), owner_id=self.owner_id
        )
        # the whole address: a wrong size or extension is served as 404 too (design D2)
        if wanted.keys() - {media_url(media) for media in found}:
            raise _missing_image()

    async def check_reviewed_images(self, body: str) -> None:
        """What `check_images` asks, and that no id in the text is still without an image: one
        uploaded to it later would reach readers without having been reviewed (design D5)."""
        await self.check_images(body)
        wanted = mentioned_media_ids(body)
        if not wanted:
            return
        found = await media_repositories.find_in_use(self.session, wanted, owner_id=self.owner_id)
        if wanted - {media.id for media in found}:
            raise _missing_image()

    async def _lock(
        self, post_id: uuid.UUID
    ) -> Row[PostWorkingCopy, Post | None, str | None, PostReview | None]:
        """A post that is not deleted, with writers of it held back until the commit."""
        if await self._lock_copy(post_id) is None:
            raise post_not_found()
        row = await self._find(post_id)
        assert row  # locked above
        return row

    async def _refuse_under_review(self, post_id: uuid.UUID) -> PostReview | None:
        """Keep the text the site owner is reading as it was submitted; the returned review, if
        any. The caller holds the lock of the working copy, so no submission can arrive after the
        answer."""
        review = await review_repositories.lock_state(self.session, post_id)
        if review and review.state == "pending":
            raise ConflictError(
                "文章在等待审核，撤回后才能修改或删除", extra={"code": "under_review"}
            )
        return review

    async def _find(
        self, post_id: uuid.UUID
    ) -> Row[PostWorkingCopy, Post | None, str | None, PostReview | None] | None:
        return await repositories.find_working_copy(self.session, post_id, owner_id=self.owner_id)

    async def _lock_copy(
        self, post_id: uuid.UUID, *, include_deleted: bool = False, by_owner: bool = False
    ) -> PostWorkingCopy | None:
        await hold_membership(self.session, self.owner_id, by_owner=by_owner)
        return await repositories.lock_working_copy(
            self.session, post_id, owner_id=self.owner_id, include_deleted=include_deleted
        )

    async def _insert(self, data: CreateInput, *, now: datetime | None = None) -> bool:
        """`now` is when the draft is made; None is the database's clock."""
        content = data.model_dump(exclude={"id"}) | {"created_at": now}
        return await repositories.insert_working_copy(
            self.session, data.id, content, owner_id=self.owner_id
        )

    async def _commit_next_version(self, copy: PostWorkingCopy) -> AdminPost:
        post_id = copy.id
        copy.version += 1
        await self.session.flush()
        # the database chose the times, so read the rows back
        self.session.expire_all()
        row = await self._find(post_id)
        assert row
        # built before the commit releases the lock, so it shows this write and no later one
        result = self.to_admin_post(*row)
        await self.session.commit()
        return result

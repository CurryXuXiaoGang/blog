"""A signed-in reader becomes a writer (add-open-writing D1)."""

from __future__ import annotations

from datetime import datetime

from sqlalchemy.ext.asyncio import AsyncSession

from app.content.authors import service
from app.content.authors.models import AuthorProfile
from app.content.authors.schemas import OwnProfile, StartInput
from app.core.errors import (
    ConflictError,
    ForbiddenError,
    TooManyRequestsError,
    ValidationFailed,
)
from app.core.quota import KeyedWindowCounter, lock_quota
from app.core.quota.limits import MAX_WRITERS
from app.core.readers import begin_write
from app.core.schemas import FieldError
from app.core.writers import (
    GUIDELINES_VERSION,
    KEPT_OWNER,
    REMOVED_OWNER,
    add_writer,
    count_writers,
    find_writer,
    writing_stopped,
)


async def start_writing(
    session: AsyncSession,
    user_id: str,
    data: StartInput,
    *,
    rate: KeyedWindowCounter,
    now: datetime,
) -> tuple[OwnProfile, bool]:
    """The account's profile, and whether it was made now: who has started already gets the one
    there is, whatever was sent. All of it or nothing: an error leaves the session uncommitted.

    Never for the site owner, whom the caller refuses."""
    if user_id in (REMOVED_OWNER, KEPT_OWNER):
        # would own what authors who left have left behind (D21)
        raise ForbiddenError("该账号不能写作", extra={"code": "not_author"})
    # the account's lock first (D8): of two requests the later finds what the earlier has made
    await begin_write(session, user_id)
    record = await find_writer(session, user_id)
    if record.stopped_at is not None:
        raise writing_stopped(record.stopped_at, listed=record.listed)
    if record.listed:
        return await service.get_own_profile(session, user_id), False
    if data.guidelines_version != GUIDELINES_VERSION:
        raise ConflictError(
            "守则刚更新过，请重新看一遍，再勾选同意", extra={"code": "guidelines_changed"}
        )
    if wait := rate.wait(user_id, now):
        raise TooManyRequestsError(
            f"24 小时内最多开始 {rate.limit} 次", wait, extra={"code": "start_limit"}
        )
    # held until the commit, so that two cannot both take the last place
    await lock_quota(session, "writers")
    if await count_writers(session) >= MAX_WRITERS:
        raise ConflictError("名额已满，有人退出后才能开始", extra={"code": "writers_full"})
    await add_writer(session, user_id, GUIDELINES_VERSION)
    profile = await _agreed_profile(session, user_id, data)
    # counted while the account's lock is held: a deletion notice, which forgets the account's
    # counts, comes after it
    rate.take(user_id, now)
    try:
        await session.commit()
    except Exception:
        rate.give_back(user_id, now)
        raise
    return OwnProfile(handle=profile.handle, name=profile.name, bio=profile.bio), True


async def _agreed_profile(session: AsyncSession, user_id: str, data: StartInput) -> AuthorProfile:
    """Refuses what is wrong with the fields and the missing agreement together."""
    errors: list[dict[str, str]] = []
    try:
        profile = await service.create_profile(
            session, user_id, handle=data.handle, name=data.name, bio=data.bio
        )
    except ValidationFailed as refused:
        errors = refused.errors
    if not data.agreed:
        error = FieldError(field="agreed", code="agreement_required", message="要先同意才能开始")
        errors = [*errors, error.model_dump()]
    if errors:
        raise ValidationFailed(errors)
    return profile

"""What the site owner sees of the pen names and bios that wait, and decides (add-profile-review).
Those of a writer who never published are not here: they are approved with the first post."""

from __future__ import annotations

import uuid
from collections.abc import AsyncGenerator
from contextlib import asynccontextmanager
from datetime import UTC

from sqlalchemy.ext.asyncio import AsyncSession

from app.content.admin_service import clean_reason, review_gone
from app.content.authors import names, repositories
from app.content.authors import service as authors
from app.content.authors.models import AuthorProfile
from app.content.authors.schemas import ProfileText
from app.content.review.schemas import PendingProfile, PendingProfilePage
from app.content.review.service import decided_soon, hold_writer
from app.core.quota import lock_quota


def _proposal(profile: AuthorProfile) -> tuple[str, str] | None:
    """The name and bio that wait; None when nothing does."""
    name, bio = profile.proposed_name, profile.proposed_bio
    if profile.proposed_at is None or name is None or bio is None:
        return None
    return name, bio


def _listed(profile: AuthorProfile) -> PendingProfile:
    name, bio = _proposal(profile) or (profile.name, profile.bio)  # only waiting ones are listed
    assert profile.proposed_at
    return PendingProfile(
        profile_id=profile.id,
        handle=profile.handle,
        current=ProfileText(name=profile.name, bio=profile.bio),
        proposed=ProfileText(name=name, bio=bio),
        seen=authors.seen_of(profile.handle, name, bio),
        proposed_at=profile.proposed_at.astimezone(UTC),
        mixed_scripts=names.mixes_scripts(name),
        uncommon_letters=names.has_uncommon_letters(name),
    )


class ProfileReviewService:
    def __init__(self, session: AsyncSession) -> None:
        self.session = session

    async def list(self, page: int, page_size: int) -> PendingProfilePage:
        total = await repositories.count_proposals(self.session)
        offset = (page - 1) * page_size
        # past the end there is nothing to fetch, and a huge page would overflow the database offset
        rows = (
            await repositories.list_proposals(self.session, offset=offset, limit=page_size)
            if offset < total
            else []
        )
        return PendingProfilePage(
            items=[_listed(profile) for profile in rows],
            page=page,
            page_size=page_size,
            total=total,
        )

    async def approve(self, profile_id: uuid.UUID, seen: str) -> None:
        """Make what the site owner read the writer's public name and bio."""
        async with self._deciding(profile_id):
            # before the profile row, never after it
            await lock_quota(self.session, authors.PEN_NAMES)
            profile, name, bio = await self._locked(profile_id, seen)
            # an unchanged name is not compared: publishing a bio must not fail over the name
            if name != profile.name:
                await authors.refuse_taken_name(self.session, profile.id, name)
            await authors.publish_profile(self.session, profile.id, name, bio)
            await self.session.commit()

    async def give_back(self, profile_id: uuid.UUID, seen: str, reason: str) -> None:
        """Tell the writer why; readers see no change."""
        reason = clean_reason(reason)
        async with self._deciding(profile_id):
            await self._locked(profile_id, seen)
            await authors.return_proposal(self.session, profile_id, reason)
            await self.session.commit()

    @asynccontextmanager
    async def _deciding(self, profile_id: uuid.UUID) -> AsyncGenerator[None]:
        """Holds the list row of the profile's writer, the first lock of all, and waits only so
        long for any of them."""
        message = "有别的操作正在处理这份资料，请稍后再试"
        async with decided_soon(self.session, message, "profile_busy"):
            profile = await repositories.find_profile_by_id(self.session, profile_id)
            if profile is None or profile.user_id is None:
                raise review_gone()
            await hold_writer(self.session, profile.user_id)
            yield

    async def _locked(self, profile_id: uuid.UUID, seen: str) -> tuple[AuthorProfile, str, str]:
        """The profile, its row now locked, and what waits on it, if that is what was read."""
        profile = await repositories.find_profile_by_id(self.session, profile_id, lock=True)
        proposal = _proposal(profile) if profile else None
        if (
            profile is None
            or proposal is None
            or authors.seen_of(profile.handle, *proposal) != seen
        ):
            raise review_gone()
        return profile, *proposal

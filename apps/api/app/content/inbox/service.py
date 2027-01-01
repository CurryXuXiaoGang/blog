"""Storing an accepted package as a draft (design D5, D6).

The only writes are uploads and one transaction for the draft, which leaves an existing id as it
is. The one thing it may delete is a draft nobody touched, when the package asks to replace it.
Each step has its own session, because an upload holds the quota lock until its session ends.
Unavailable storage or database raises; sending again then reuses what was stored.
"""

from __future__ import annotations

import asyncio
import uuid
from collections.abc import Callable
from dataclasses import dataclass, field
from datetime import datetime
from typing import Literal

from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.content import repositories
from app.content.admin_schemas import CreateInput
from app.content.admin_service import DRAFT_CHANGED, AdminService, is_untouched_channel_draft
from app.content.inbox.package import Package, media_id, post_id, render_body
from app.content.media import repositories as media_repositories
from app.content.media.service import MediaService, local_media_ids
from app.core.errors import ConflictError, TooManyRequestsError, ValidationFailed
from app.core.quota import ByteBudget
from app.core.storage import ObjectStorage


@dataclass(frozen=True)
class Outcome:
    status: Literal["saved", "exists", "rejected", "failed"]
    message: str
    post_id: uuid.UUID | None = None
    errors: list[dict[str, str]] = field(default_factory=list)


class DraftStore:
    def __init__(
        self,
        sessions: async_sessionmaker[AsyncSession],
        storage: ObjectStorage,
        clock: Callable[[], datetime],
        memory: ByteBudget,
        public_site_url: str,
    ) -> None:
        self._sessions = sessions
        self._storage = storage
        self._clock = clock
        self._memory = memory
        self._public_site_url = public_site_url

    @property
    def public_site_url(self) -> str:
        return self._public_site_url

    async def store(self, package: Package) -> Outcome:
        """`package` as `read_package` returns it: checked, its short fields trimmed."""
        async with self._sessions() as session:
            draft_id, broken = await self._draft_id(session, package)
            if draft_id is None:
                return _exists(broken[-1])
            old_ids = await self._check_address(session, package, broken)
        if isinstance(old_ids, Outcome):
            return old_ids

        urls = {}
        try:
            await self._check_room(package)
            for image in package.images:
                urls[image.placeholder] = await self._upload(image.data)
        except TooManyRequestsError as error:
            return _over_limit("daily_limit", error.message)
        except ConflictError as error:
            code = error.extra.get("code") if error.extra else None
            if code not in ("storage_full", "site_full"):
                raise
            return _over_limit(str(code), error.message)

        data = CreateInput(
            id=draft_id,
            slug=package.slug,
            title=package.title,
            summary=package.summary,
            body_markdown=render_body(package.body, urls),
            language=package.language,
        )
        async with self._sessions() as session:
            if package.replace:
                # what was seen before the uploads is checked again, under lock
                try:
                    created = await self._admin(session).replace_drafts(data, old_ids)
                except ConflictError as error:
                    if not error.extra or error.extra.get("code") != "draft_changed":
                        raise
                    return _slug_refused("draft_changed", error.message)
            else:
                _, created = await self._admin(session).create(data)
        # not created: someone else stored it meanwhile, and theirs is left as it is
        return Outcome("saved", "已保存", draft_id) if created else _exists(draft_id)

    async def _draft_id(
        self, session: AsyncSession, package: Package
    ) -> tuple[uuid.UUID | None, list[uuid.UUID]]:
        """The id to store the package under, and the drafts passed over for lacking a picture.

        None when the package is already stored; the last id of the list is then that draft.
        Deleted drafts do not count, nor does an untouched one whose picture has been deleted.
        An id another writer holds is passed over too, and nothing of that draft is read.
        """
        broken: list[uuid.UUID] = []
        n = 0
        while True:
            # hashing every picture is not work for the event loop
            draft_id = await asyncio.to_thread(post_id, package, n)
            row = await repositories.find_working_copy(session, draft_id, owner_id=None)
            if row is None:
                if not await repositories.working_copy_exists(session, draft_id):
                    return draft_id, broken
            elif not row[0].deleted_at:
                copy, post = row[0], row[1]
                if not (
                    is_untouched_channel_draft(copy, post)
                    and await _lacks_a_picture(session, copy.body_markdown)
                ):
                    return None, [draft_id]
                broken.append(draft_id)
            n += 1

    async def _check_address(
        self, session: AsyncSession, package: Package, broken: list[uuid.UUID]
    ) -> Outcome | set[uuid.UUID]:
        """Why a package not yet stored may not be; else the drafts it is to replace."""
        try:
            # addresses written by hand; the placeholders are not addresses yet
            await self._admin(session).check_images(package.body)
        except ValidationFailed as refused:
            assert refused.extra
            errors: list[dict[str, str]] = refused.extra["errors"]  # type: ignore[assignment]
            return _rejected([error | {"field": "body"} for error in errors])

        if await repositories.find_slug_owner(session, package.slug) is not None:
            return _slug_refused("slug_taken", "这个地址已被使用")
        holders = [
            row.id
            for row in await repositories.list_draft_addresses(session, owner_id=None)
            # compared as publishing would write it
            if row.slug.strip() == package.slug
        ]
        if not holders:
            return set()
        if package.replace:
            for holder in holders:
                row = await repositories.find_working_copy(session, holder, owner_id=None)
                assert row  # working copies are never removed
                if not is_untouched_channel_draft(row[0], row[1]):
                    return _slug_refused("draft_changed", DRAFT_CHANGED)
            return set(holders)
        if set(holders) <= set(broken):
            return _slug_refused("draft_image_deleted", "草稿里有图片已删，加 --replace 重存")
        message = "这个地址被另一篇草稿占用；要换掉没改过的代存草稿请加 --replace"
        return _slug_refused("slug_taken", message)

    async def _check_room(self, package: Package) -> None:
        """Before anything is uploaded: the limits must have room for the whole package."""
        async with self._sessions() as session:
            sizes = {}
            for image in package.images:
                n = 0
                while True:
                    image_id = await asyncio.to_thread(media_id, image.data, n)
                    row = await media_repositories.find(session, image_id, owner_id=None)
                    if row is None:
                        if not await media_repositories.exists(session, image_id):
                            break
                    elif not row.deleted_at:
                        break
                    # a deleted one or another writer's keeps its id: `_upload` passes over it too
                    n += 1
                sizes[image_id] = image.clean_size
            await self._media(session).room_for(sizes)

    async def _upload(self, data: bytes) -> str:
        """The address of the stored picture; a deleted one is stored again under another id."""
        n = 0
        while True:
            image_id = await asyncio.to_thread(media_id, data, n)
            async with self._sessions() as session:
                try:
                    stored, _ = await self._media(session).upload(image_id, data)
                except ConflictError as error:
                    if not error.extra or error.extra.get("code") != "id_in_use":
                        raise
                    n += 1
                else:
                    return stored.url

    def _media(self, session: AsyncSession) -> MediaService:
        """Pictures from the channel are the site owner's."""
        return MediaService(session, self._storage, self._clock, self._memory, owner_id=None)

    def _admin(self, session: AsyncSession) -> AdminService:
        return AdminService(
            session, public_site_url=self._public_site_url, owner_id=None, clock=self._clock
        )


async def _lacks_a_picture(session: AsyncSession, body: str) -> bool:
    wanted = local_media_ids(body)
    if not wanted:
        return False
    found = await media_repositories.find_in_use(session, wanted, owner_id=None)
    return len(found) < len(wanted)


def _exists(draft_id: uuid.UUID) -> Outcome:
    return Outcome("exists", "已存在", draft_id)


def _rejected(errors: list[dict[str, str]]) -> Outcome:
    return Outcome("rejected", errors[0]["message"], errors=errors)


def _over_limit(code: str, message: str) -> Outcome:
    return _rejected([{"field": "images", "code": code, "message": message}])


def _slug_refused(code: str, message: str) -> Outcome:
    return _rejected([{"field": "slug", "code": code, "message": message}])

from __future__ import annotations

import logging
import re
import unicodedata

from sqlalchemy.exc import IntegrityError, SQLAlchemyError
from sqlalchemy.ext.asyncio import AsyncSession

from app.content.authors import repositories
from app.content.authors.models import AuthorProfile
from app.content.authors.schemas import (
    AuthorList,
    OwnProfile,
    ProfileInput,
    PublicAuthor,
    PublicAuthorDetail,
)
from app.core.errors import NotFoundError, ValidationFailed
from app.core.schemas import FieldError
from app.core.writers import hold_membership

logger = logging.getLogger(__name__)

HANDLE = re.compile(r"[a-z0-9-]{2,30}")
# compared case folded: nobody may pose as the signature of a removed account
RESERVED_NAMES = frozenset({"已注销的作者", "former author"})
_LONGEST_NAME = 30
_LONGEST_BIO = 100
# controls, unseen format characters (look-alike names), line and paragraph breaks, and lone
# surrogates, which cannot be stored
_NOT_IN_A_NAME = frozenset({"Cc", "Cf", "Cs", "Zl", "Zp"})
# the bio keeps format characters: emoji are joined with them
_NOT_IN_A_BIO = _NOT_IN_A_NAME - {"Cf"}
# default ignorable, so unseen too, but not in those categories: joiners of marks, Hangul and Khmer
# fillers, variation selectors, tags
_UNSEEN_IN_A_NAME = re.compile(
    r"[\u034f\u115f\u1160\u17b4\u17b5\u180b-\u180f\u3164\ufe00-\ufe0f\uffa0\U000e0000-\U000e0fff]"
)


def _public(profile: AuthorProfile, post_count: int) -> PublicAuthor:
    return PublicAuthor(
        handle=profile.handle, name=profile.name, bio=profile.bio, post_count=post_count
    )


async def list_authors(session: AsyncSession) -> AuthorList:
    rows = await repositories.list_published_authors(session)
    return AuthorList(items=[_public(profile, count) for profile, count in rows])


async def _views(session: AsyncSession, user_id: str | None) -> int | None:
    """None if the total cannot be read: the rest of the author is still served."""
    try:
        # a savepoint: a failed statement would otherwise abort the transaction
        async with session.begin_nested():
            return await repositories.sum_views(session, user_id)
    except SQLAlchemyError as error:
        # the class only: the message holds the statement
        logger.warning("author views could not be read error=%s", type(error).__name__)
        return None


async def get_author(session: AsyncSession, handle: str, *, with_views: bool) -> PublicAuthorDetail:
    # anything else cannot be stored, and PostgreSQL rejects NUL in a query parameter
    row = await repositories.find_author(session, handle) if HANDLE.fullmatch(handle) else None
    if row is None:
        raise NotFoundError("作者不存在", headers={"Cache-Control": "no-store"})
    profile, count = row
    views = await _views(session, profile.user_id) if with_views else None
    return PublicAuthorDetail(**_public(profile, count).model_dump(), views=views)


def _has(value: str, categories: frozenset[str]) -> bool:
    return any(unicodedata.category(char) in categories for char in value)


def _refused_in_a_name(name: str) -> bool:
    return _has(name, _NOT_IN_A_NAME) or _UNSEEN_IN_A_NAME.search(name) is not None


def _name_error(name: str) -> FieldError | None:
    if _refused_in_a_name(name):
        return FieldError(field="name", code="name_invalid", message="含有不允许的字符")
    if not 1 <= len(name) <= _LONGEST_NAME:
        message = f"笔名要 1 到 {_LONGEST_NAME} 个字符"
        return FieldError(field="name", code="name_length", message=message)
    if name.casefold() in RESERVED_NAMES:
        message = "这个笔名是保留名，不能使用"
        return FieldError(field="name", code="name_reserved", message=message)
    return None


def _bio_error(bio: str) -> FieldError | None:
    if _has(bio, _NOT_IN_A_BIO):
        return FieldError(field="bio", code="bio_invalid", message="含有不允许的字符")
    if len(bio) > _LONGEST_BIO:
        message = f"最多 {_LONGEST_BIO} 个字符"
        return FieldError(field="bio", code="bio_length", message=message)
    return None


async def get_own_profile(session: AsyncSession, user_id: str | None) -> OwnProfile:
    profile = await repositories.find_profile(session, user_id)
    if profile is None:
        raise NotFoundError("还没有作者资料", extra={"code": "profile_missing"})
    return OwnProfile(handle=profile.handle, name=profile.name, bio=profile.bio)


async def update_own_profile(
    session: AsyncSession, user_id: str | None, data: ProfileInput
) -> OwnProfile:
    """Changes the profile there is; it never creates one (design D13)."""
    await hold_membership(session, user_id)
    current = await get_own_profile(session, user_id)
    name, bio = data.name.strip(), data.bio.strip()
    # HTML shows a run of spaces as one, so two names differing only there would look the same;
    # a refused name is left as sent, or splitting would swallow the break it is refused for
    # NFC for the same reason: one composed and one decomposed letter look alike
    if not _refused_in_a_name(name):
        name = unicodedata.normalize("NFC", " ".join(name.split()))
    if errors := [e.model_dump() for e in (_name_error(name), _bio_error(bio)) if e]:
        raise ValidationFailed(errors)
    try:
        await repositories.update_profile(session, user_id, name=name, bio=bio)
        await session.commit()
    except IntegrityError as error:
        await session.rollback()
        if not repositories.is_name_conflict(error):
            raise
        taken = FieldError(field="name", code="name_taken", message="这个笔名已经有人用了")
        raise ValidationFailed([taken.model_dump()]) from None
    return OwnProfile(handle=current.handle, name=name, bio=bio)

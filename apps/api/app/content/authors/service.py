from __future__ import annotations

import re
import unicodedata

from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.content.author_data.repositories import is_handle_retired
from app.content.authors import repositories
from app.content.authors.models import AuthorProfile
from app.content.authors.schemas import AuthorList, OwnProfile, ProfileInput, PublicAuthor
from app.core.errors import NotFoundError, ValidationFailed
from app.core.schemas import FieldError
from app.core.writers import hold_membership

HANDLE = re.compile(r"[a-z0-9-]{2,30}")
# how the feed, whose reader's language is unknown, signs a post without a pen name
FEED_UNSIGNED = "未署名 · Unsigned"
FEED_FORMER_AUTHOR = "已注销的作者 · Former author"
# compared case folded: nobody may pose as a signature the site writes itself
RESERVED_NAMES = frozenset(
    name.casefold() for name in ("已注销的作者", "Former author", FEED_FORMER_AUTHOR, FEED_UNSIGNED)
)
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


async def get_author(session: AsyncSession, handle: str) -> PublicAuthor:
    # anything else cannot be stored, and PostgreSQL rejects NUL in a query parameter
    row = await repositories.find_author(session, handle) if HANDLE.fullmatch(handle) else None
    if row is None:
        raise NotFoundError("作者不存在", headers={"Cache-Control": "no-store"})
    profile, count = row
    return _public(profile, count)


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


def _tidy(name: str, bio: str) -> tuple[str, str]:
    """Both as they are kept."""
    name, bio = name.strip(), bio.strip()
    # HTML shows a run of spaces as one, so two names differing only there would look the same;
    # a refused name is left as sent, or splitting would swallow the break it is refused for
    # NFC for the same reason: one composed and one decomposed letter look alike
    if not _refused_in_a_name(name):
        name = unicodedata.normalize("NFC", " ".join(name.split()))
    return name, bio


def _refuse(*errors: FieldError | None) -> None:
    if found := [error.model_dump() for error in errors if error]:
        raise ValidationFailed(found)


def _name_taken() -> FieldError:
    return FieldError(field="name", code="name_taken", message="这个笔名已经有人用了")


def _handle_taken() -> FieldError:
    return FieldError(field="handle", code="handle_taken", message="这个地址已被使用")


def _handle_error(handle: str) -> FieldError | None:
    if HANDLE.fullmatch(handle):
        return None
    message = "主页地址要 2 到 30 个小写字母、数字或连字符"
    return FieldError(field="handle", code="handle_invalid", message=message)


async def _handle_retired(session: AsyncSession, handle: str) -> FieldError | None:
    if not await is_handle_retired(session, handle):
        return None
    return FieldError(field="handle", code="handle_retired", message="这个地址不能用")


async def create_profile(
    session: AsyncSession, user_id: str, *, handle: str, name: str, bio: str
) -> AuthorProfile:
    """The only way a writer gets a profile (add-open-writing D9). Does not commit; after an error
    the caller rolls back."""
    name, bio = _tidy(name, bio)
    _refuse(_name_error(name), _handle_error(handle), _bio_error(bio))
    try:
        profile = await repositories.add_profile(
            session, user_id, handle=handle, name=name, bio=bio
        )
    except IntegrityError as error:
        name_met = repositories.is_name_conflict(error)
        handle_met = repositories.is_handle_conflict(error)
        if not name_met and not handle_met:
            raise
        # the database names one of them only: both are said at once
        name_met = name_met or await repositories.is_name_used(session, name)
        handle_met = handle_met or await repositories.is_handle_used(session, handle)
        _refuse(
            _name_taken() if name_met else None,
            _handle_taken() if handle_met else await _handle_retired(session, handle),
        )
    # only now that the address is held: a writer who was leaving freed and retired it at once
    _refuse(await _handle_retired(session, handle))
    return profile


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
    name, bio = _tidy(data.name, data.bio)
    _refuse(_name_error(name), _bio_error(bio))
    try:
        await repositories.update_profile(session, user_id, name=name, bio=bio)
        await session.commit()
    except IntegrityError as error:
        await session.rollback()
        if not repositories.is_name_conflict(error):
            raise
        raise ValidationFailed([_name_taken().model_dump()]) from None
    return OwnProfile(handle=current.handle, name=name, bio=bio)

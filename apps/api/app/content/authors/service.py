from __future__ import annotations

import re
import unicodedata
import uuid

from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.content.authors import names, repositories
from app.content.authors.models import AuthorProfile
from app.content.authors.schemas import AuthorList, OwnProfile, ProfileInput, PublicAuthor
from app.core.errors import NotFoundError, ValidationFailed
from app.core.quota import lock_quota
from app.core.schemas import FieldError
from app.core.writers import hold_membership

HANDLE = re.compile(r"[a-z0-9-]{2,30}")
# compared case folded: not even the site owner may pose as the signature of a removed account
_NOT_FOR_THE_OWNER = frozenset({"已注销的作者", "former author"})
# held while a pen name is compared with the others and saved
_PEN_NAMES = "pen-names"
_LONGEST_NAME = 30
_LONGEST_BIO = 100
# controls, line and paragraph breaks, and lone surrogates, which cannot be stored; format
# characters stay, emoji are joined with them
_NOT_IN_A_BIO = frozenset({"Cc", "Cs", "Zl", "Zp"})
# a name may hold letters, numbers, punctuation, symbols and U+0020, plus marks sitting on a letter;
# every other category is refused, private use and unassigned among them
_SEEN_IN_A_NAME = frozenset("LNPS")
# U+FE0F turns the symbol right before it into an emoji, as keyboards type "❤️"
_EMOJI_SELECTOR = "\ufe0f"
# unseen or blank although the category says otherwise: joiners of marks, Hangul and Khmer fillers,
# variation selectors, tags, blank braille, blank note head and hieroglyphs, object replacement,
# Khitan filler
_UNSEEN_IN_A_NAME = re.compile(
    r"[\u034f\u115f\u1160\u17b4\u17b5\u180b-\u180f\u3164\ufe00-\ufe0e\uffa0\U000e0000-\U000e0fff"
    r"\u2800\U0001d159\U00013441\U00013442\ufffc\U00016fe4]"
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
    """Whether some character of the name cannot be seen (add-profile-review D7)."""
    if _UNSEEN_IN_A_NAME.search(name):
        return True
    on_letter = False  # whether the last character that is not a mark is a letter
    previous = ""  # the category of the character right before
    for char in unicodedata.normalize("NFC", name):
        category = unicodedata.category(char)
        if char == _EMOJI_SELECTOR:
            if not previous.startswith("S"):
                return True
        elif category.startswith("M"):
            if not on_letter:
                return True
        # the other spaces become U+0020 when the name is saved
        elif category != "Zs" and category[0] not in _SEEN_IN_A_NAME:
            return True
        else:
            on_letter = category.startswith("L")
        previous = category
    return False


def _name_error(name: str, *, by_owner: bool) -> FieldError | None:
    if _refused_in_a_name(name):
        return FieldError(field="name", code="name_invalid", message="含有不允许的字符")
    if not 1 <= len(name) <= _LONGEST_NAME:
        message = f"笔名要 1 到 {_LONGEST_NAME} 个字符"
        return FieldError(field="name", code="name_length", message=message)
    reserved = name.casefold() in _NOT_FOR_THE_OWNER if by_owner else names.is_reserved(name)
    if reserved:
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


def _name_taken() -> ValidationFailed:
    taken = FieldError(field="name", code="name_taken", message="这个笔名已经有人用了")
    return ValidationFailed([taken.model_dump()])


async def refuse_taken_name(session: AsyncSession, profile_id: uuid.UUID, name: str) -> None:
    """Refuses a name that passes for someone else's. Holds `pen-names` until the transaction
    ends, so that no such name can be saved in between; take it before the profile row."""
    await lock_quota(session, _PEN_NAMES)
    others = await repositories.names_of_others(session, profile_id)
    if any(names.alike(name, other) for other in others):
        raise _name_taken()


async def _own_profile(session: AsyncSession, user_id: str | None) -> AuthorProfile:
    profile = await repositories.find_profile(session, user_id)
    if profile is None:
        raise NotFoundError("还没有作者资料", extra={"code": "profile_missing"})
    return profile


async def get_own_profile(session: AsyncSession, user_id: str | None) -> OwnProfile:
    profile = await _own_profile(session, user_id)
    return OwnProfile(handle=profile.handle, name=profile.name, bio=profile.bio)


async def update_own_profile(
    session: AsyncSession, user_id: str | None, data: ProfileInput
) -> OwnProfile:
    """Changes the profile there is; it never creates one (design D13)."""
    await hold_membership(session, user_id)
    current = await _own_profile(session, user_id)
    name, bio = data.name.strip(), data.bio.strip()
    # HTML shows a run of spaces as one, so two names differing only there would look the same;
    # a refused name is left as sent, or splitting would swallow the break it is refused for
    # NFC for the same reason: one composed and one decomposed letter look alike
    if not _refused_in_a_name(name):
        name = unicodedata.normalize("NFC", " ".join(name.split()))
    found = (_name_error(name, by_owner=user_id is None), _bio_error(bio))
    if errors := [e.model_dump() for e in found if e]:
        raise ValidationFailed(errors)
    # an unchanged name is not compared: saving a bio must not fail over the name
    if name != current.name:
        if user_id is None:
            # the owner is not compared, but must wait like everyone else: swapping names with a
            # writer at the same moment could leave both waiting on the unique index
            await lock_quota(session, _PEN_NAMES)
        else:
            await refuse_taken_name(session, current.id, name)
    # read now: a rollback expires the row
    handle = current.handle
    try:
        await repositories.update_profile(session, user_id, name=name, bio=bio)
        await session.commit()
    except IntegrityError as error:
        await session.rollback()
        if not repositories.is_name_conflict(error):
            raise
        raise _name_taken() from None
    return OwnProfile(handle=handle, name=name, bio=bio)

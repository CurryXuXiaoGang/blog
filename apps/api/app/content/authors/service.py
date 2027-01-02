from __future__ import annotations

import hashlib
import json
import logging
import re
import unicodedata
import uuid
from collections.abc import Callable
from datetime import datetime

from sqlalchemy.exc import IntegrityError, SQLAlchemyError
from sqlalchemy.ext.asyncio import AsyncSession

from app.content.author_data.repositories import is_handle_retired
from app.content.authors import names, repositories
from app.content.authors.models import AuthorProfile
from app.content.authors.schemas import (
    AuthorList,
    OwnProfile,
    ProfileInput,
    ProfileText,
    Proposal,
    PublicAuthor,
    PublicAuthorDetail,
    ReviewedProfile,
)
from app.core.errors import ConflictError, NotFoundError, TooManyRequestsError, ValidationFailed
from app.core.quota import KeyedWindowCounter, lock_quota
from app.core.schemas import FieldError
from app.core.writers import hold_membership

logger = logging.getLogger(__name__)

HANDLE = re.compile(r"[a-z0-9-]{2,30}")
# how the feed, whose reader's language is unknown, signs a post without a pen name
FEED_UNSIGNED = "未署名 · Unsigned"
FEED_FORMER_AUTHOR = "已注销的作者 · Former author"
# compared case folded: not even the site owner may pose as a signature the site writes itself
_NOT_FOR_THE_OWNER = frozenset(
    name.casefold() for name in ("已注销的作者", "Former author", FEED_FORMER_AUTHOR, FEED_UNSIGNED)
)
# held while a pen name is compared with the others and saved
PEN_NAMES = "pen-names"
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
# emoji too, though Unicode files them under letters and punctuation: ‼ ⁉ ℹ 〰 〽
_EMOJI_NOT_SYMBOLS = frozenset("\u203c\u2049\u2139\u3030\u303d")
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


async def get_author(
    session: AsyncSession, handle: str, *, follows_enabled: bool, with_views: bool
) -> PublicAuthorDetail:
    # anything else cannot be stored, and PostgreSQL rejects NUL in a query parameter
    row = await repositories.find_author(session, handle) if HANDLE.fullmatch(handle) else None
    if row is None:
        raise NotFoundError("作者不存在", headers={"Cache-Control": "no-store"})
    profile, count = row
    views = await _views(session, profile.user_id) if with_views else None
    return PublicAuthorDetail(
        **_public(profile, count).model_dump(),
        followable=follows_enabled and count > 0,
        views=views,
    )


def _has(value: str, categories: frozenset[str]) -> bool:
    return any(unicodedata.category(char) in categories for char in value)


def _refused_in_a_name(name: str) -> bool:
    """Whether some character of the name cannot be seen (add-profile-review D7)."""
    if _UNSEEN_IN_A_NAME.search(name):
        return True
    on_letter = False  # whether the last character that is not a mark is a letter
    previous = ""  # the character right before
    for char in unicodedata.normalize("NFC", name):
        category = unicodedata.category(char)
        if char == _EMOJI_SELECTOR:
            if not previous or not (
                unicodedata.category(previous).startswith("S") or previous in _EMOJI_NOT_SYMBOLS
            ):
                return True
        elif category.startswith("M"):
            if not on_letter:
                return True
        # the other spaces become U+0020 when the name is saved
        elif category != "Zs" and category[0] not in _SEEN_IN_A_NAME:
            return True
        else:
            on_letter = category.startswith("L")
        previous = char
    return False


def _name_error(name: str, *, by_owner: bool) -> FieldError | None:
    if _refused_in_a_name(name):
        return FieldError(field="name", code="name_invalid", message="含有不允许的字符")
    if not 1 <= len(name) <= _LONGEST_NAME:
        message = f"笔名要 1 到 {_LONGEST_NAME} 个字符"
        return FieldError(field="name", code="name_length", message=message)
    reserved = name.casefold() in _NOT_FOR_THE_OWNER
    # what passes for a whole signature of the feed is kept from everyone as the signature is
    feed = any(names.alike(name, signed) for signed in (FEED_FORMER_AUTHOR, FEED_UNSIGNED))
    if reserved or feed or (not by_owner and names.is_reserved(name)):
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


def _taken_name() -> FieldError:
    return FieldError(field="name", code="name_taken", message="这个笔名已经有人用了")


def _name_taken() -> ValidationFailed:
    return ValidationFailed([_taken_name().model_dump()])


async def refuse_taken_name(session: AsyncSession, profile_id: uuid.UUID | None, name: str) -> None:
    """Refuses a name that passes for someone else's; no `profile_id`: the writer has no profile
    yet, and every name there is belongs to someone else. Holds `pen-names` until the transaction
    ends, so that no such name can be saved in between; take it before the profile row."""
    await lock_quota(session, PEN_NAMES)
    others = await repositories.names_of_others(session, profile_id)
    if any(names.alike(name, other) for other in others):
        raise _name_taken()


async def _own_profile(
    session: AsyncSession, user_id: str | None, *, lock: bool = False
) -> AuthorProfile:
    profile = await repositories.find_own_profile(session, user_id, lock=lock)
    if profile is None:
        raise NotFoundError("还没有作者资料", extra={"code": "profile_missing"})
    return profile


async def _own_view(session: AsyncSession, profile: AuthorProfile) -> OwnProfile:
    """The profile as its writer sees it; `profile` must have been read with what waits."""
    proposal = None
    if profile.proposed_name is not None and profile.proposed_bio is not None:
        proposal = Proposal(
            name=profile.proposed_name,
            bio=profile.proposed_bio,
            state="pending" if profile.proposed_at else "returned",
            reason=profile.proposal_reason,
        )
    user_id = profile.user_id
    return OwnProfile(
        handle=profile.handle,
        name=profile.name,
        bio=profile.bio,
        proposal=proposal,
        is_public=await repositories.find_author(session, profile.handle) is not None,
        awaits_first_post=user_id is not None
        and not await repositories.has_been_published(session, user_id),
    )


async def get_own_profile(session: AsyncSession, user_id: str | None) -> OwnProfile:
    return await _own_view(session, await _own_profile(session, user_id))


def _cleaned(data: ProfileInput, *, by_owner: bool) -> tuple[str, str]:
    """The name and bio as they would be stored."""
    name, bio = data.name.strip(), data.bio.strip()
    # HTML shows a run of spaces as one, so two names differing only there would look the same;
    # a refused name is left as sent, or splitting would swallow the break it is refused for
    # NFC for the same reason: one composed and one decomposed letter look alike
    if not _refused_in_a_name(name):
        name = unicodedata.normalize("NFC", " ".join(name.split()))
    found = (_name_error(name, by_owner=by_owner), _bio_error(bio))
    if errors := [e.model_dump() for e in found if e]:
        raise ValidationFailed(errors)
    return name, bio


def _refuse(*errors: FieldError | None) -> None:
    if found := [error.model_dump() for error in errors if error]:
        raise ValidationFailed(found)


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


async def _cleaned_for_new(
    session: AsyncSession, handle: str, name: str, bio: str
) -> tuple[str, str]:
    """`_cleaned`; when it refuses, what is wrong with the address is said along with it."""
    errors: list[dict[str, str]] = []
    try:
        name, bio = _cleaned(ProfileInput(name=name, bio=bio), by_owner=False)
    except ValidationFailed as refused:
        errors = refused.errors
    if error := _handle_error(handle):
        errors = [*errors, error.model_dump()]
    elif errors:
        used = await repositories.is_handle_used(session, handle)
        found = _handle_taken() if used else await _handle_retired(session, handle)
        errors = [*errors, *([found.model_dump()] if found else [])]
    if errors:
        order = ("name", "handle", "bio")  # as the form has them
        raise ValidationFailed(sorted(errors, key=lambda e: order.index(e["field"])))
    return name, bio


async def create_profile(
    session: AsyncSession, user_id: str, *, handle: str, name: str, bio: str
) -> AuthorProfile:
    """The only way a writer gets a profile (add-open-writing D9). Does not commit; after an error
    the caller rolls back."""
    name, bio = await _cleaned_for_new(session, handle, name, bio)
    try:
        await refuse_taken_name(session, None, name)  # before the profile row is written
    except ValidationFailed as refused:
        used = await repositories.is_handle_used(session, handle)
        found = _handle_taken() if used else await _handle_retired(session, handle)
        errors = [*refused.errors, *([found.model_dump()] if found else [])]
        raise ValidationFailed(errors) from None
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
            _taken_name() if name_met else None,
            _handle_taken() if handle_met else await _handle_retired(session, handle),
        )
    # only now that the address is held: a writer who was leaving freed and retired it at once
    _refuse(await _handle_retired(session, handle))
    return profile


def _is_new_name(profile: AuthorProfile, name: str) -> bool:
    """Whether the writer does not hold `name` already: a returned one is free again."""
    return name != profile.name and not (profile.proposed_at and name == profile.proposed_name)


async def _lock_for_writer(session: AsyncSession, user_id: str, name: str) -> AuthorProfile:
    """The writer's profile, locked; and `name` compared with the others if it is new to them.
    An unchanged name is not compared: saving a bio must not fail over the name."""
    hold_names = False
    while True:
        await hold_membership(session, user_id)
        seen = await _own_profile(session, user_id)
        hold_names = hold_names or _is_new_name(seen, name)
        if hold_names:  # before the profile row, never after it
            await lock_quota(session, PEN_NAMES)
        profile = await _own_profile(session, user_id, lock=True)
        if not _is_new_name(profile, name):
            return profile
        if hold_names:
            await refuse_taken_name(session, profile.id, name)
            return profile
        # another save got in between and gave the name up: start over, holding `pen-names`
        await session.rollback()
        hold_names = True


async def update_own_profile(
    session: AsyncSession,
    user_id: str | None,
    data: ProfileInput,
    *,
    rate: KeyedWindowCounter,
    clock: Callable[[], datetime],
) -> OwnProfile:
    """Changes the profile there is; it never creates one (design D13). The site owner's change
    is public at once; another writer's waits for the owner once a post of theirs was public."""
    if user_id is None:
        return await _update_owners(session, data)
    await hold_membership(session, user_id)
    await _own_profile(session, user_id)  # a missing profile is told before anything wrong in it
    name, bio = _cleaned(data, by_owner=False)
    profile = await _lock_for_writer(session, user_id, name)
    # what is stored already: what waits, or else what readers see
    if profile.proposed_at:
        stored = (profile.proposed_name, profile.proposed_bio)
    elif profile.proposed_name is None:
        stored = (profile.name, profile.bio)
    else:  # returned: saving anything asks again, or takes it back
        stored = None
    if (name, bio) == stored:
        return await _own_view(session, profile)

    now = clock()
    waiting = profile.proposed_at is not None
    values: dict[str, str | datetime | None] = {
        "proposed_name": None,
        "proposed_bio": None,
        "proposed_at": None,
        "proposal_reason": None,
    }
    # looked at with the row held, so that an approval just committed is seen
    if not await repositories.has_been_published(session, user_id):
        values |= {"name": name, "bio": bio}
    elif (name, bio) != (profile.name, profile.bio):
        values |= {"proposed_name": name, "proposed_bio": bio, "proposed_at": now}
    try:
        await repositories.update_profile(session, profile.id, values)
        # built before the commit releases the row, so it shows this write and no later one
        saved = await _own_view(session, await _own_profile(session, user_id))
        # last, so that a change refused for any other reason is not counted
        if seconds := rate.take(user_id, now):
            await session.rollback()
            raise TooManyRequestsError(
                f"24 小时内最多改 {rate.limit} 次资料",
                seconds,
                extra={"code": "profile_limit", "params": {"limit": rate.limit}},
            )
        try:
            await session.commit()
        except BaseException:
            rate.give_back(user_id, now)  # only what was stored counts
            raise
    except IntegrityError as error:
        await session.rollback()
        if not repositories.is_name_conflict(error):
            raise
        raise _name_taken() from None
    if values["proposed_at"] and not waiting:
        # an alarm matches these exact words: nothing may be added to them (design D9)
        logger.info("review_submitted")
    return saved


def _to_publish(profile: AuthorProfile) -> tuple[str, str]:
    """The name and bio readers see once a post of the writer's is approved: what waits, or else
    what is public. A returned proposal is not among them. `profile` must have been read with what
    waits."""
    waiting = profile.proposed_at is not None
    if waiting and profile.proposed_name is not None and profile.proposed_bio is not None:
        return profile.proposed_name, profile.proposed_bio
    return profile.name, profile.bio


def seen_of(handle: str, name: str, bio: str) -> str:
    """Stands for one profile as the site owner read it (add-profile-review D4)."""
    text = json.dumps([handle, name, bio], ensure_ascii=False)
    return hashlib.sha256(text.encode()).hexdigest()


async def profile_to_publish(session: AsyncSession, user_id: str) -> ReviewedProfile | None:
    """None: the writer has no profile."""
    profile = await repositories.find_own_profile(session, user_id)
    if profile is None:
        return None
    first = not await repositories.has_been_published(session, user_id)
    name, bio = _to_publish(profile)
    changed = first or (name, bio) != (profile.name, profile.bio)
    # with every post offline readers see neither the name nor the bio, though they once did
    is_public = await repositories.find_author(session, profile.handle) is not None
    return ReviewedProfile(
        handle=profile.handle,
        name=name,
        bio=bio,
        current=ProfileText(name=profile.name, bio=profile.bio) if changed and is_public else None,
        seen=seen_of(profile.handle, name, bio),
        changed=changed,
        first=first,
        mixed_scripts=names.mixes_scripts(name),
        uncommon_letters=names.has_uncommon_letters(name),
    )


def _profile_changed() -> ConflictError:
    return ConflictError("作者刚改了资料，请重新看一遍再决定", extra={"code": "profile_changed"})


def _no_profile() -> ConflictError:
    # not `profile_changed`: looking again would not help the site owner (design D26)
    return ConflictError(
        "这位作者还没有填笔名，填好以后才能通过", extra={"code": "profile_missing"}
    )


async def accept_profile(session: AsyncSession, user_id: str, seen: str) -> None:
    """Approve the profile the site owner read along with a post, before the post is published
    and in the same transaction; does not commit. The profile row stays locked until the commit,
    so that a writer who never published cannot save over what is about to become public."""

    async def to_compare(profile: AuthorProfile) -> bool:
        """Whether the name becomes public with this approval and has to be compared."""
        first = not await repositories.has_been_published(session, user_id)
        return first or _to_publish(profile)[0] != profile.name

    unlocked = await repositories.find_own_profile(session, user_id)
    if unlocked is None:
        raise _no_profile()
    hold_names = await to_compare(unlocked)
    if hold_names:  # before the profile row, never after it
        await lock_quota(session, PEN_NAMES)
    profile = await repositories.find_own_profile(session, user_id, lock=True)
    if profile is None:
        raise _no_profile()
    name, bio = _to_publish(profile)
    if seen_of(profile.handle, name, bio) != seen:
        raise _profile_changed()
    if await to_compare(profile):
        if not hold_names:  # the row changed since it was first read
            raise _profile_changed()
        await refuse_taken_name(session, profile.id, name)
    if profile.proposed_at is not None:
        await publish_profile(session, profile.id, name, bio)


async def publish_profile(
    session: AsyncSession, profile_id: uuid.UUID, name: str, bio: str
) -> None:
    """Make `name` and `bio` what readers see, and keep nothing of what waited; does not commit.
    The caller holds `pen-names` and then the profile row."""
    values = {
        "name": name,
        "bio": bio,
        "proposed_name": None,
        "proposed_bio": None,
        "proposed_at": None,
        "proposal_reason": None,
    }
    try:
        await repositories.update_profile(session, profile_id, values)
    except IntegrityError as error:
        await session.rollback()
        if not repositories.is_name_conflict(error):
            raise
        raise _name_taken() from None


async def return_proposal(session: AsyncSession, profile_id: uuid.UUID, reason: str) -> None:
    """Give what waits back to its writer with why; readers see no change. Does not commit; the
    caller holds the profile row."""
    values = {"proposed_at": None, "proposal_reason": reason}
    await repositories.update_profile(session, profile_id, values)


async def _update_owners(session: AsyncSession, data: ProfileInput) -> OwnProfile:
    current = await _own_profile(session, None)
    name, bio = _cleaned(data, by_owner=True)
    # the owner is not compared, but must wait like everyone else: swapping names with a
    # writer at the same moment could leave both waiting on the unique index
    if name != current.name:
        await lock_quota(session, PEN_NAMES)
    try:
        await repositories.update_profile(session, current.id, {"name": name, "bio": bio})
        saved = await _own_view(session, await _own_profile(session, None))
        await session.commit()
    except IntegrityError as error:
        await session.rollback()
        if not repositories.is_name_conflict(error):
            raise
        raise _name_taken() from None
    return saved

"""What one account may keep and do, by whether it is the site owner's (design D1, D6)."""

from __future__ import annotations

from dataclasses import dataclass

# every account but the site owner's, together; the owner's own room is not part of it
GUEST_IMAGE_BYTES = 3 * 1024**3
# submissions a writer may make in 24 hours (post-review design D9)
DAILY_SUBMITS = 10
# accounts that have started writing, the site owner's not among them (add-open-writing D10)
MAX_WRITERS = 200
# times an account may start writing in 24 hours: leaving resets what it has used (D14)
DAILY_STARTS = 3
# changes of their pen name and bio a writer other than the site owner may save in 24 hours
# (add-profile-review D8)
DAILY_PROFILE_CHANGES = 10


@dataclass(frozen=True)
class Limits:
    daily_images: int
    image_bytes: int  # deleted but restorable ones included
    drafts: int | None  # None: no limit
    daily_drafts: int | None  # new ones, deleted since or not
    pending_reviews: int | None  # the site owner's posts are never reviewed


_OWNER = Limits(
    daily_images=50,
    image_bytes=2 * 1024**3,
    drafts=None,
    daily_drafts=None,
    pending_reviews=None,
)
_GUEST = Limits(
    daily_images=20,
    image_bytes=200 * 1024**2,
    drafts=100,
    daily_drafts=50,
    pending_reviews=3,
)


def limits_for(*, is_owner: bool) -> Limits:
    return _OWNER if is_owner else _GUEST

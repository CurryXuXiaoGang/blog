"""What one account may keep and do, by whether it is the site owner's (design D1, D6)."""

from __future__ import annotations

from dataclasses import dataclass

# every account but the site owner's, together; the owner's own room is not part of it
GUEST_IMAGE_BYTES = 3 * 1024**3


@dataclass(frozen=True)
class Limits:
    daily_images: int
    image_bytes: int  # deleted but restorable ones included
    drafts: int | None  # None: no limit
    daily_drafts: int | None  # new ones, deleted since or not
    daily_publishes: int | None


_OWNER = Limits(
    daily_images=50,
    image_bytes=2 * 1024**3,
    drafts=None,
    daily_drafts=None,
    daily_publishes=None,
)
_INVITED = Limits(
    daily_images=20,
    image_bytes=200 * 1024**2,
    drafts=100,
    daily_drafts=50,
    daily_publishes=5,
)


def limits_for(*, is_owner: bool) -> Limits:
    return _OWNER if is_owner else _INVITED

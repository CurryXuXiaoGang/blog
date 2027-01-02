"""Who writes besides the site owner: whoever has started writing and is not stopped."""

from __future__ import annotations

from app.core.writers.guidelines import GUIDELINES_VERSION
from app.core.writers.models import AuthorAccount, WritingStop
from app.core.writers.repositories import (
    KEPT_OWNER,
    REMOVED_OWNER,
    WriterRecord,
    add_writer,
    count_writers,
    find_writer,
    forget_stop,
    lock_member,
    lock_stops,
)
from app.core.writers.service import (
    hold_membership,
    resume_writing,
    stop_writing,
    writing_stopped,
)

__all__ = [
    "GUIDELINES_VERSION",
    "KEPT_OWNER",
    "REMOVED_OWNER",
    "AuthorAccount",
    "WriterRecord",
    "WritingStop",
    "add_writer",
    "count_writers",
    "find_writer",
    "forget_stop",
    "hold_membership",
    "lock_member",
    "lock_stops",
    "resume_writing",
    "stop_writing",
    "writing_stopped",
]

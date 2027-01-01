from __future__ import annotations

from datetime import datetime
from typing import Literal

from app.core.schemas import CamelModel

ReviewState = Literal["pending", "returned"]


class OwnReview(CamelModel):
    """Where the writer's own post stands with the site owner."""

    state: ReviewState
    submitted_at: datetime
    reason: str | None  # the owner's, only once returned

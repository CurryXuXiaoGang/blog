from __future__ import annotations

from datetime import datetime
from typing import Literal

from pydantic import ConfigDict, StrictBool, field_validator

from app.core.schemas import CamelModel


class LeaveInput(CamelModel):
    model_config = ConfigDict(extra="forbid")

    keep_published: StrictBool
    # it cannot be undone, so a request has to say that it means it
    confirm: Literal[True]

    @field_validator("confirm", mode="before")
    @classmethod
    def _literal_true(cls, value: object) -> object:
        # Literal[True] alone also takes 1 and 1.0
        if value is not True:
            raise ValueError("must be true")
        return value


class MyData(CamelModel):
    is_owner: bool
    # 0 when an export may be made now
    retry_after_seconds: int
    images_available: bool
    # the wait is there because the export now open has had all its requests
    download_spent: bool
    # null unless the site owner has stopped the caller
    stopped_at: datetime | None
    # whether whoever leaves now could start writing again
    open_writing: bool

from __future__ import annotations

from typing import Literal

from pydantic import ConfigDict, StrictBool

from app.core.schemas import CamelModel


class LeaveInput(CamelModel):
    model_config = ConfigDict(extra="forbid")

    keep_published: StrictBool
    # it cannot be undone, so a request has to say that it means it
    confirm: Literal[True]

from __future__ import annotations

from datetime import datetime

from pydantic import BaseModel, ConfigDict
from pydantic.alias_generators import to_camel


class CamelModel(BaseModel):
    """Base model that serialises field names as camelCase aliases."""

    model_config = ConfigDict(alias_generator=to_camel, populate_by_name=True)


class FieldError(CamelModel):
    field: str
    code: str
    message: str


class CurrentVersion(CamelModel):
    """The stored version that a stale write lost to."""

    version: int
    saved_at: datetime
    status: str

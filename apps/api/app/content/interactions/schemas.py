from __future__ import annotations

from app.core.schemas import CamelModel


class ViewStats(CamelModel):
    views: int

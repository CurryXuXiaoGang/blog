from __future__ import annotations

import app.core.auth.models  # noqa: F401
import app.core.legal.models  # noqa: F401

# Import Base so its metadata is available for Alembic; downstream changes add model imports here.
from app.core.db.base import Base

__all__ = ["Base"]

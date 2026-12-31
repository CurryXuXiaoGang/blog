from __future__ import annotations

from sqlalchemy import ColumnElement, SQLColumnExpression


def owned_by(column: SQLColumnExpression[str | None], owner_id: str | None) -> ColumnElement[bool]:
    """Rows of one writer; None is the site owner, stored as NULL."""
    return column.is_(None) if owner_id is None else column == owner_id

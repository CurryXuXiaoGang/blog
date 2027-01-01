from __future__ import annotations

from sqlalchemy import ColumnElement, SQLColumnExpression, and_, func


def owned_by(column: SQLColumnExpression[str | None], owner_id: str | None) -> ColumnElement[bool]:
    """Rows of one writer; None is the site owner, stored as NULL."""
    return column.is_(None) if owner_id is None else column == owner_id


def same_owner(
    left: SQLColumnExpression[str | None], right: SQLColumnExpression[str | None]
) -> ColumnElement[bool]:
    """`left IS NOT DISTINCT FROM right`, in a form PostgreSQL can hash join on."""
    # the first half is what it hashes; alone it would take an empty id for the owner's NULL
    return and_(
        func.coalesce(left, "") == func.coalesce(right, ""), left.is_not_distinct_from(right)
    )

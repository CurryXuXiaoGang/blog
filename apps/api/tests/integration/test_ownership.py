from __future__ import annotations

from itertools import product

from sqlalchemy import Text, column, select, values
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.db.ownership import same_owner


async def test_作者公开资料__连表的归属比较与IS_NOT_DISTINCT_FROM相同(
    db_session: AsyncSession,
) -> None:
    # NULL is the site owner; an empty account id must not pass for it
    owners = [None, "", "account-a", "account-b"]
    pairs = values(column("a", Text), column("b", Text), name="pairs").data(
        list(product(owners, owners))
    )

    rows = await db_session.execute(
        select(
            pairs.c.a,
            pairs.c.b,
            same_owner(pairs.c.a, pairs.c.b),
            pairs.c.a.is_not_distinct_from(pairs.c.b),
        )
    )

    found = {(a, b): (same, expected) for a, b, same, expected in rows}
    assert found == {(a, b): (a == b, a == b) for a, b in product(owners, owners)}

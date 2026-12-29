"""The cap on image bytes held until they are sent (design D38)."""

from __future__ import annotations

import asyncio

from app.core.quota import ByteBudget


async def test_额度内立即拿到超出排到归还为止() -> None:
    budget = ByteBudget(10, wait_seconds=5)
    assert await budget.acquire(6)
    assert await budget.acquire(4)
    third = asyncio.ensure_future(budget.acquire(5))
    await asyncio.sleep(0)
    budget.release(4)
    await asyncio.sleep(0.01)
    assert not third.done()

    budget.release(6)

    assert await third
    assert budget.used == 5


async def test_排队按先后大的不会被后来的小的越过() -> None:
    budget = ByteBudget(10, wait_seconds=5)
    assert await budget.acquire(8)
    large = asyncio.ensure_future(budget.acquire(6))
    await asyncio.sleep(0)
    small = asyncio.ensure_future(budget.acquire(1))
    await asyncio.sleep(0.01)
    assert not small.done()

    budget.release(8)

    assert await large
    assert await small
    assert budget.used == 7


async def test_排太久拿不到且不占额度也不堵住后面的() -> None:
    budget = ByteBudget(10, wait_seconds=0.05)
    assert await budget.acquire(8)

    assert not await budget.acquire(6)

    assert budget.used == 8
    assert await budget.acquire(2)


async def test_排队中被取消不占额度() -> None:
    budget = ByteBudget(10, wait_seconds=5)
    assert await budget.acquire(10)
    waiting = asyncio.ensure_future(budget.acquire(1))
    await asyncio.sleep(0)

    waiting.cancel()
    await asyncio.gather(waiting, return_exceptions=True)
    budget.release(10)

    assert budget.used == 0
    assert await budget.acquire(10)

"""Proves: post-authoring / 同时进行的写请求上限. The places by themselves."""

from __future__ import annotations

import asyncio

import pytest

from app.core.quota.slots import Places


def _all_free(places: Places) -> bool:
    return not places._taken and places._free._value == places.total


async def test_同时进行的写请求上限__每个账号满了立即被拒() -> None:
    places = Places(2, 3, wait_seconds=60)
    assert await places.enter("a")
    assert await places.enter("a")

    async with asyncio.timeout(20):  # no measure of speed
        assert not await places.enter("a")
        assert await places.enter("b")

    places.leave("a")
    assert await places.enter("a")
    for key in ("a", "a", "b"):
        places.leave(key)
    assert _all_free(places)


async def test_同时进行的写请求上限__合计满了排队先来先得() -> None:
    places = Places(2, 1, wait_seconds=60)
    assert await places.enter("a")
    first = asyncio.create_task(places.enter("b"))
    second = asyncio.create_task(places.enter("c"))
    await asyncio.sleep(0)
    assert not first.done()

    places.leave("a")
    assert await first
    assert not second.done()
    places.leave("b")
    assert await second
    places.leave("c")
    assert _all_free(places)


async def test_同时进行的写请求上限__排队等不到或被取消都不占名额() -> None:
    places = Places(1, 1, wait_seconds=0.01)
    assert await places.enter("a")

    assert not await places.enter("b")
    places.wait_seconds = 60
    waiting = asyncio.create_task(places.enter("b"))
    await asyncio.sleep(0)
    waiting.cancel()
    with pytest.raises(asyncio.CancelledError):
        await waiting

    places.leave("a")
    assert _all_free(places)

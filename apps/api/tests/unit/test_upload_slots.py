"""Proves: media / 别人传图不挡住站长. The places that uploads of others take, by themselves."""

from __future__ import annotations

from app.core.quota.slots import Slots


def test_别人传图不挡住站长__同一个键同时只有一个() -> None:
    slots = Slots(6)

    assert slots.enter("a")
    assert not slots.enter("a")
    assert slots.enter("b")

    slots.leave("a")

    assert slots.enter("a")
    assert not slots.enter("b")


def test_别人传图不挡住站长__合计满了第七个进不来() -> None:
    slots = Slots(6)
    assert all(slots.enter(str(n)) for n in range(6))

    assert not slots.enter("6")
    assert not slots.enter("6")  # a refusal took nothing and gave nothing back

    slots.leave("0")

    assert slots.enter("6")
    assert not slots.enter("0")


def test_别人传图不挡住站长__不限合计时仍是每个键一个() -> None:
    slots = Slots(None)

    assert all(slots.enter(str(n)) for n in range(100))
    assert not slots.enter("0")

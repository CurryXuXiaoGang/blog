from __future__ import annotations

from typing import cast

from sqlalchemy import DateTime, ForeignKey, Integer, MetaData, String, Table, UniqueConstraint
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column

from app.core.db.base import NAMING_CONVENTION, TimestampMixin


def test_db_base__约束命名约定生效() -> None:
    # Verify NAMING_CONVENTION produces deterministic pk_/uq_/fk_ constraint names.
    local_meta = MetaData(naming_convention=NAMING_CONVENTION)

    class LocalBase(DeclarativeBase):
        metadata = local_meta

    class Parent(LocalBase):
        __tablename__ = "nb_parent"
        id: Mapped[int] = mapped_column(Integer, primary_key=True)
        name: Mapped[str] = mapped_column(String(50))
        __table_args__ = (UniqueConstraint("name"),)

    class Child(LocalBase):
        __tablename__ = "nb_child"
        id: Mapped[int] = mapped_column(Integer, primary_key=True)
        parent_id: Mapped[int] = mapped_column(Integer, ForeignKey("nb_parent.id"))

    parent_table = cast(Table, Parent.__table__)
    child_table = cast(Table, Child.__table__)

    pk_name = parent_table.primary_key.name
    assert isinstance(pk_name, str) and pk_name.startswith("pk_"), (
        f"Expected pk_ prefix, got: {pk_name}"
    )

    uq_constraints = [
        c for c in parent_table.constraints if isinstance(c.name, str) and c.name.startswith("uq_")
    ]
    assert len(uq_constraints) >= 1, "No uq_ constraint found on Parent"

    for fkc in list(child_table.foreign_key_constraints):
        assert isinstance(fkc.name, str) and fkc.name.startswith("fk_"), (
            f"Expected fk_ prefix, got: {fkc.name}"
        )


def test_db_base__TimestampMixin两列为timestamptz且非空() -> None:
    # Verify TimestampMixin columns carry timezone=True and nullable=False.
    # Using a local DeclarativeBase so this model is not added to app's Base.metadata
    # (which would cause alembic check to report phantom tables).
    class _LocalBase(DeclarativeBase):
        pass

    class _TimestampModel(_LocalBase, TimestampMixin):
        __tablename__ = "_test_ts_check"
        id: Mapped[int] = mapped_column(Integer, primary_key=True)

    model_table = cast(Table, _TimestampModel.__table__)
    created = model_table.columns["created_at"]
    updated = model_table.columns["updated_at"]

    # DateTime is the concrete type; cast away the TypeEngine[Any] base
    created_type = cast(DateTime, created.type)
    updated_type = cast(DateTime, updated.type)

    assert created_type.timezone is True, "created_at must be timestamptz (timezone=True)"
    assert updated_type.timezone is True, "updated_at must be timestamptz (timezone=True)"
    assert created.nullable is False, "created_at must not be nullable"
    assert updated.nullable is False, "updated_at must not be nullable"

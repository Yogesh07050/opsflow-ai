"""Declarative base and shared model mixins."""

from __future__ import annotations

import enum
import uuid
from datetime import datetime
from typing import Any

from sqlalchemy import DateTime, MetaData, func
from sqlalchemy import Enum as SAEnum
from sqlalchemy.dialects.postgresql import JSONB, UUID
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column

from app.core.time import utcnow

# Deterministic constraint names make Alembic migrations reviewable and reversible.
NAMING_CONVENTION = {
    "ix": "ix_%(column_0_label)s",
    "uq": "uq_%(table_name)s_%(column_0_N_name)s",
    "ck": "ck_%(table_name)s_%(constraint_name)s",
    "fk": "fk_%(table_name)s_%(column_0_name)s_%(referred_table_name)s",
    "pk": "pk_%(table_name)s",
}


class Base(DeclarativeBase):
    metadata = MetaData(naming_convention=NAMING_CONVENTION)
    type_annotation_map = {
        uuid.UUID: UUID(as_uuid=True),
        datetime: DateTime(timezone=True),
        dict[str, Any]: JSONB,
    }


class UUIDPrimaryKeyMixin:
    # sort_order keeps the primary key first in generated DDL regardless of MRO.
    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4, sort_order=-100)


class TimestampMixin:
    # Python-side defaults/onupdate keep the values in the session after a flush, so serialising a
    # just-committed object never triggers an implicit (async-unsafe) refresh. Server defaults
    # remain for rows created outside the ORM.
    created_at: Mapped[datetime] = mapped_column(
        server_default=func.now(), default=utcnow, nullable=False, sort_order=100
    )
    updated_at: Mapped[datetime] = mapped_column(
        server_default=func.now(), default=utcnow, onupdate=utcnow, nullable=False, sort_order=101
    )


def enum_column(enum_cls: type[enum.Enum], *, length: int = 32) -> SAEnum:
    """Store enums as plain VARCHAR values.

    Native PostgreSQL enums make adding a status value a schema migration with
    locking semantics; a VARCHAR with application-level validation keeps the
    workflow status sets evolvable while still rejecting unknown values on write.
    """
    return SAEnum(
        enum_cls,
        native_enum=False,
        length=length,
        create_constraint=False,
        values_callable=lambda members: [m.value for m in members],
        validate_strings=True,
    )

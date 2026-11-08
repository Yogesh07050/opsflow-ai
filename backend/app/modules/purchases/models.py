"""Purchase records: created when a purchase request is approved. Never implies payment."""

from __future__ import annotations

import uuid
from datetime import datetime
from decimal import Decimal
from enum import StrEnum
from typing import Any

from sqlalchemy import ForeignKey, Index, Numeric, String, Text, UniqueConstraint, text
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from app.database.base import Base, TimestampMixin, UUIDPrimaryKeyMixin, enum_column


class PurchaseStatus(StrEnum):
    APPROVED = "APPROVED"  # approved internally; ordering/payment happen outside OpsFlow
    ORDERED = "ORDERED"  # marked manually by procurement
    RECEIVED = "RECEIVED"
    CANCELLED = "CANCELLED"


class PurchaseRecord(UUIDPrimaryKeyMixin, TimestampMixin, Base):
    __tablename__ = "purchase_records"
    __table_args__ = (
        UniqueConstraint("organization_id", "reference"),
        Index("ix_purchase_records_organization_id_created_at", "organization_id", "created_at"),
    )

    organization_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("organizations.id", ondelete="CASCADE"), nullable=False
    )
    request_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("operation_requests.id", ondelete="CASCADE"), unique=True, nullable=False
    )
    reference: Mapped[str] = mapped_column(String(20), nullable=False)  # PO-0042
    title: Mapped[str] = mapped_column(String(200), nullable=False)
    description: Mapped[str | None] = mapped_column(Text)
    vendor_name: Mapped[str | None] = mapped_column(String(200))
    vendor_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("vendors.id", ondelete="SET NULL")
    )
    amount: Mapped[Decimal] = mapped_column(Numeric(18, 2), nullable=False)
    currency: Mapped[str] = mapped_column(String(3), nullable=False)
    category: Mapped[str | None] = mapped_column(String(100))
    line_items: Mapped[list[dict[str, Any]]] = mapped_column(
        JSONB, nullable=False, default=list, server_default=text("'[]'::jsonb")
    )
    requested_by_user_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("users.id", ondelete="RESTRICT"), nullable=False
    )
    approvals: Mapped[list[dict[str, Any]]] = mapped_column(
        JSONB, nullable=False, default=list, server_default=text("'[]'::jsonb")
    )
    approved_at: Mapped[datetime | None]
    status: Mapped[PurchaseStatus] = mapped_column(
        enum_column(PurchaseStatus), nullable=False, default=PurchaseStatus.APPROVED
    )
    idempotency_key: Mapped[str] = mapped_column(String(160), unique=True, nullable=False)

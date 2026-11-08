"""Expense register: one row per approved expense request."""

from __future__ import annotations

import uuid
from datetime import date, datetime
from decimal import Decimal
from enum import StrEnum

from sqlalchemy import Date, ForeignKey, Index, Numeric, String, Text
from sqlalchemy.orm import Mapped, mapped_column

from app.database.base import Base, TimestampMixin, UUIDPrimaryKeyMixin, enum_column


class ExpenseStatus(StrEnum):
    RECORDED = "RECORDED"  # approved and in the register; reimbursement is handled outside OpsFlow
    REIMBURSED = "REIMBURSED"  # marked manually by finance


class Expense(UUIDPrimaryKeyMixin, TimestampMixin, Base):
    __tablename__ = "expenses"
    __table_args__ = (
        Index("ix_expenses_organization_id_expense_date", "organization_id", "expense_date"),
        Index("ix_expenses_organization_id_employee", "organization_id", "employee_user_id"),
        Index("ix_expenses_organization_id_receipt_hash", "organization_id", "receipt_sha256"),
    )

    organization_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("organizations.id", ondelete="CASCADE"), nullable=False
    )
    request_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("operation_requests.id", ondelete="CASCADE"), unique=True, nullable=False
    )
    reference: Mapped[str] = mapped_column(String(20), nullable=False)
    employee_user_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("users.id", ondelete="RESTRICT"), nullable=False
    )
    merchant: Mapped[str] = mapped_column(String(200), nullable=False)
    expense_date: Mapped[date] = mapped_column(Date, nullable=False)
    amount: Mapped[Decimal] = mapped_column(Numeric(18, 2), nullable=False)
    currency: Mapped[str] = mapped_column(String(3), nullable=False)
    tax_amount: Mapped[Decimal | None] = mapped_column(Numeric(18, 2))
    category: Mapped[str | None] = mapped_column(String(100))
    payment_method: Mapped[str | None] = mapped_column(String(50))
    notes: Mapped[str | None] = mapped_column(Text)
    receipt_document_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("documents.id", ondelete="SET NULL")
    )
    receipt_sha256: Mapped[str | None] = mapped_column(String(64))
    status: Mapped[ExpenseStatus] = mapped_column(
        enum_column(ExpenseStatus), nullable=False, default=ExpenseStatus.RECORDED
    )
    approved_by_user_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("users.id", ondelete="SET NULL")
    )
    approved_at: Mapped[datetime | None]
    reimbursed_at: Mapped[datetime | None]
    reimbursed_by_user_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("users.id", ondelete="SET NULL")
    )
    idempotency_key: Mapped[str] = mapped_column(String(160), unique=True, nullable=False)

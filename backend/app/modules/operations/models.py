"""Operation requests — the unified entity behind purchases, expenses and vendor onboarding."""

from __future__ import annotations

import uuid
from datetime import datetime
from decimal import Decimal
from enum import StrEnum
from typing import TYPE_CHECKING, Any

from sqlalchemy import ForeignKey, Index, Integer, Numeric, String, Text, UniqueConstraint, text
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.database.base import Base, TimestampMixin, UUIDPrimaryKeyMixin, enum_column

if TYPE_CHECKING:
    from app.modules.auth.models import User
    from app.modules.documents.models import Document


class RequestType(StrEnum):
    PURCHASE = "PURCHASE"
    EXPENSE = "EXPENSE"
    VENDOR_ONBOARDING = "VENDOR_ONBOARDING"


class RequestStatus(StrEnum):
    DRAFT = "DRAFT"
    SUBMITTED = "SUBMITTED"
    PROCESSING = "PROCESSING"
    VALIDATING = "VALIDATING"
    NEEDS_INFORMATION = "NEEDS_INFORMATION"
    PENDING_APPROVAL = "PENDING_APPROVAL"
    APPROVED = "APPROVED"
    REJECTED = "REJECTED"
    COMPLETED = "COMPLETED"
    FAILED = "FAILED"
    CANCELLED = "CANCELLED"


TERMINAL_STATUSES: frozenset[RequestStatus] = frozenset(
    {RequestStatus.COMPLETED, RequestStatus.REJECTED, RequestStatus.CANCELLED}
)
EDITABLE_STATUSES: frozenset[RequestStatus] = frozenset(
    {RequestStatus.DRAFT, RequestStatus.NEEDS_INFORMATION}
)
CANCELLABLE_STATUSES: frozenset[RequestStatus] = frozenset(
    {
        RequestStatus.DRAFT,
        RequestStatus.SUBMITTED,
        RequestStatus.NEEDS_INFORMATION,
        RequestStatus.PENDING_APPROVAL,
    }
)

REFERENCE_PREFIX: dict[RequestType, str] = {
    RequestType.PURCHASE: "PR",
    RequestType.EXPENSE: "EX",
    RequestType.VENDOR_ONBOARDING: "VO",
}


class RequestPriority(StrEnum):
    LOW = "LOW"
    NORMAL = "NORMAL"
    HIGH = "HIGH"
    URGENT = "URGENT"


class OperationRequest(UUIDPrimaryKeyMixin, TimestampMixin, Base):
    __tablename__ = "operation_requests"
    __table_args__ = (
        UniqueConstraint("organization_id", "request_number"),
        Index("ix_operation_requests_organization_id_status", "organization_id", "status"),
        Index(
            "ix_operation_requests_organization_id_request_type", "organization_id", "request_type"
        ),
        Index("ix_operation_requests_organization_id_created_at", "organization_id", "created_at"),
        Index(
            "ix_operation_requests_organization_id_submitted_by",
            "organization_id",
            "submitted_by_user_id",
        ),
    )

    organization_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("organizations.id", ondelete="CASCADE"), nullable=False
    )
    request_number: Mapped[int] = mapped_column(Integer, nullable=False)
    reference: Mapped[str] = mapped_column(String(20), nullable=False)  # e.g. PR-0042
    request_type: Mapped[RequestType] = mapped_column(enum_column(RequestType), nullable=False)
    status: Mapped[RequestStatus] = mapped_column(
        enum_column(RequestStatus), nullable=False, default=RequestStatus.DRAFT
    )
    priority: Mapped[RequestPriority] = mapped_column(
        enum_column(RequestPriority), nullable=False, default=RequestPriority.NORMAL
    )
    title: Mapped[str] = mapped_column(String(200), nullable=False)
    description: Mapped[str] = mapped_column(Text, nullable=False, default="")
    submitted_by_user_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("users.id", ondelete="RESTRICT"), nullable=False
    )

    # Type-specific business data, validated by the per-type Pydantic schema before storage.
    data: Mapped[dict[str, Any]] = mapped_column(
        JSONB, nullable=False, default=dict, server_default=text("'{}'::jsonb")
    )
    # Denormalised for filtering, sorting and analytics.
    amount: Mapped[Decimal | None] = mapped_column(Numeric(18, 2))
    currency: Mapped[str | None] = mapped_column(String(3))
    category: Mapped[str | None] = mapped_column(String(100))

    # Results written by the pipeline.
    ai_summary: Mapped[str | None] = mapped_column(Text)
    ai_classification: Mapped[dict[str, Any] | None] = mapped_column(JSONB)
    ai_missing_information: Mapped[dict[str, Any] | None] = mapped_column(JSONB)
    validation_result: Mapped[dict[str, Any] | None] = mapped_column(JSONB)

    # Information requests (from validation or an approver).
    information_request: Mapped[str | None] = mapped_column(Text)
    information_requested_by_user_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("users.id", ondelete="SET NULL")
    )
    information_requested_at: Mapped[datetime | None]
    resubmission_count: Mapped[int] = mapped_column(
        Integer, nullable=False, default=0, server_default=text("0")
    )

    current_execution_id: Mapped[
        uuid.UUID | None
    ]  # latest workflow execution (no FK: avoids a cycle)
    failure_reason: Mapped[str | None] = mapped_column(Text)
    submitted_at: Mapped[datetime | None]
    decided_at: Mapped[datetime | None]
    completed_at: Mapped[datetime | None]
    cancelled_at: Mapped[datetime | None]

    submitted_by: Mapped[User] = relationship(foreign_keys=[submitted_by_user_id])
    documents: Mapped[list[Document]] = relationship(
        back_populates="request", order_by="Document.created_at"
    )

    @property
    def is_terminal(self) -> bool:
        return self.status in TERMINAL_STATUSES

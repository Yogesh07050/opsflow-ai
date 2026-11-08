"""Human approvals: one row per required decision, plus an append-only history."""

from __future__ import annotations

import uuid
from datetime import datetime
from enum import StrEnum
from typing import TYPE_CHECKING, Any

from sqlalchemy import ForeignKey, Index, Integer, String, Text, func
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.permissions import Role
from app.core.time import utcnow
from app.database.base import Base, TimestampMixin, UUIDPrimaryKeyMixin, enum_column

if TYPE_CHECKING:
    from app.modules.auth.models import User
    from app.modules.operations.models import OperationRequest


class ApprovalStatus(StrEnum):
    PENDING = "PENDING"
    APPROVED = "APPROVED"
    REJECTED = "REJECTED"
    INFO_REQUESTED = "INFO_REQUESTED"
    CANCELLED = "CANCELLED"


class ApprovalAction(StrEnum):
    CREATED = "CREATED"
    APPROVED = "APPROVED"
    REJECTED = "REJECTED"
    INFO_REQUESTED = "INFO_REQUESTED"
    COMMENTED = "COMMENTED"
    CANCELLED = "CANCELLED"


class ApprovalRequest(UUIDPrimaryKeyMixin, TimestampMixin, Base):
    __tablename__ = "approval_requests"
    __table_args__ = (
        Index("ix_approval_requests_organization_id_status", "organization_id", "status"),
        Index(
            "ix_approval_requests_organization_id_assigned",
            "organization_id",
            "assigned_to_user_id",
            "status",
        ),
        Index("ix_approval_requests_request_id", "request_id"),
    )

    organization_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("organizations.id", ondelete="CASCADE"), nullable=False
    )
    request_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("operation_requests.id", ondelete="CASCADE"), nullable=False
    )
    execution_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("workflow_executions.id", ondelete="SET NULL")
    )
    sequence: Mapped[int] = mapped_column(Integer, nullable=False, default=1)  # tier order
    required_role: Mapped[Role] = mapped_column(enum_column(Role), nullable=False)
    assigned_to_user_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("users.id", ondelete="SET NULL")
    )
    status: Mapped[ApprovalStatus] = mapped_column(
        enum_column(ApprovalStatus), nullable=False, default=ApprovalStatus.PENDING
    )
    policy_rule: Mapped[dict[str, Any] | None] = mapped_column(JSONB)
    decided_by_user_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("users.id", ondelete="SET NULL")
    )
    decided_at: Mapped[datetime | None]
    decision_reason: Mapped[str | None] = mapped_column(Text)
    due_at: Mapped[datetime | None]

    request: Mapped[OperationRequest] = relationship()
    assigned_to: Mapped[User | None] = relationship(foreign_keys=[assigned_to_user_id])
    decided_by: Mapped[User | None] = relationship(foreign_keys=[decided_by_user_id])
    history: Mapped[list[ApprovalHistory]] = relationship(
        back_populates="approval",
        order_by="ApprovalHistory.created_at",
        cascade="all, delete-orphan",
    )


class ApprovalHistory(UUIDPrimaryKeyMixin, Base):
    __tablename__ = "approval_history"
    __table_args__ = (
        Index("ix_approval_history_request_id_created_at", "request_id", "created_at"),
    )

    organization_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("organizations.id", ondelete="CASCADE"), nullable=False
    )
    approval_request_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("approval_requests.id", ondelete="CASCADE"), nullable=False
    )
    request_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("operation_requests.id", ondelete="CASCADE"), nullable=False
    )
    actor_user_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("users.id", ondelete="SET NULL")
    )
    action: Mapped[ApprovalAction] = mapped_column(enum_column(ApprovalAction), nullable=False)
    comment: Mapped[str | None] = mapped_column(Text)
    details: Mapped[dict[str, Any] | None] = mapped_column(JSONB)
    created_at: Mapped[datetime] = mapped_column(
        default=utcnow, server_default=func.now(), nullable=False
    )
    channel: Mapped[str] = mapped_column(String(20), nullable=False, default="web")

    approval: Mapped[ApprovalRequest] = relationship(back_populates="history")
    actor: Mapped[User | None] = relationship(foreign_keys=[actor_user_id])

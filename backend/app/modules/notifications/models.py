"""In-app notifications (with optional e-mail delivery through the SMTP integration)."""

from __future__ import annotations

import uuid
from datetime import datetime
from enum import StrEnum
from typing import Any

from sqlalchemy import ForeignKey, Index, String, Text, UniqueConstraint
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from app.database.base import Base, TimestampMixin, UUIDPrimaryKeyMixin, enum_column


class NotificationKind(StrEnum):
    APPROVAL_REQUESTED = "approval_requested"
    REQUEST_STATUS_CHANGED = "request_status_changed"
    INFORMATION_REQUESTED = "information_requested"
    REQUEST_COMPLETED = "request_completed"
    REQUEST_REJECTED = "request_rejected"
    REQUEST_FAILED = "request_failed"
    EXPENSE_RECORDED = "expense_recorded"
    VENDOR_CREATED = "vendor_created"
    INTEGRATION_TEST = "integration_test"


class EmailStatus(StrEnum):
    NOT_SENT = "not_sent"
    QUEUED = "queued"
    SENT = "sent"
    FAILED = "failed"
    SKIPPED = "skipped"  # no SMTP integration configured


class Notification(UUIDPrimaryKeyMixin, TimestampMixin, Base):
    __tablename__ = "notifications"
    __table_args__ = (
        UniqueConstraint("organization_id", "dedupe_key"),
        Index(
            "ix_notifications_organization_id_user_id_read_at",
            "organization_id",
            "user_id",
            "read_at",
        ),
        Index("ix_notifications_organization_id_created_at", "organization_id", "created_at"),
    )

    organization_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("organizations.id", ondelete="CASCADE"), nullable=False
    )
    user_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), nullable=False
    )
    kind: Mapped[NotificationKind] = mapped_column(
        enum_column(NotificationKind, length=40), nullable=False
    )
    title: Mapped[str] = mapped_column(String(200), nullable=False)
    body: Mapped[str] = mapped_column(Text, nullable=False, default="")
    request_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("operation_requests.id", ondelete="CASCADE")
    )
    approval_request_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("approval_requests.id", ondelete="SET NULL")
    )
    payload: Mapped[dict[str, Any] | None] = mapped_column(JSONB)
    # Makes notification creation idempotent across workflow retries.
    dedupe_key: Mapped[str] = mapped_column(String(200), nullable=False)
    read_at: Mapped[datetime | None]
    email_status: Mapped[EmailStatus] = mapped_column(
        enum_column(EmailStatus), nullable=False, default=EmailStatus.NOT_SENT
    )
    email_error: Mapped[str | None] = mapped_column(Text)
    email_sent_at: Mapped[datetime | None]

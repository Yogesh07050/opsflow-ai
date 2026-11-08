"""Workflow definitions, executions and per-step records."""

from __future__ import annotations

import uuid
from datetime import datetime
from enum import StrEnum
from typing import Any

from sqlalchemy import Boolean, ForeignKey, Index, Integer, String, Text, UniqueConstraint, text
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.database.base import Base, TimestampMixin, UUIDPrimaryKeyMixin, enum_column
from app.modules.operations.models import RequestType


class StepType(StrEnum):
    PROCESS_DOCUMENTS = "process_documents"
    AI_ENRICH = "ai_enrich"
    VALIDATE = "validate"
    APPROVAL = "approval"
    CREATE_RECORD = "create_record"
    NOTIFY = "notify"
    FINALIZE = "finalize"


class ExecutionStatus(StrEnum):
    PENDING = "PENDING"
    RUNNING = "RUNNING"
    WAITING = "WAITING"  # paused for a human (approval or information)
    COMPLETED = "COMPLETED"
    FAILED = "FAILED"
    CANCELLED = "CANCELLED"


class StepStatus(StrEnum):
    PENDING = "PENDING"
    RUNNING = "RUNNING"
    WAITING = "WAITING"
    COMPLETED = "COMPLETED"
    FAILED = "FAILED"
    SKIPPED = "SKIPPED"


class WorkflowDefinition(UUIDPrimaryKeyMixin, TimestampMixin, Base):
    __tablename__ = "workflow_definitions"
    __table_args__ = (
        UniqueConstraint("organization_id", "key", "version"),
        Index(
            "ix_workflow_definitions_organization_id_request_type",
            "organization_id",
            "request_type",
        ),
    )

    organization_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("organizations.id", ondelete="CASCADE"), nullable=False
    )
    key: Mapped[str] = mapped_column(String(80), nullable=False)
    name: Mapped[str] = mapped_column(String(200), nullable=False)
    description: Mapped[str] = mapped_column(Text, nullable=False, default="")
    request_type: Mapped[RequestType] = mapped_column(enum_column(RequestType), nullable=False)
    version: Mapped[int] = mapped_column(Integer, nullable=False, default=1)
    is_active: Mapped[bool] = mapped_column(
        Boolean, nullable=False, default=True, server_default=text("true")
    )
    # Ordered steps: [{"name": str, "type": StepType, "config": {...}, "condition": {...} | null}]
    steps: Mapped[list[dict[str, Any]]] = mapped_column(JSONB, nullable=False, default=list)

    executions: Mapped[list[WorkflowExecution]] = relationship(back_populates="definition")


class WorkflowExecution(UUIDPrimaryKeyMixin, TimestampMixin, Base):
    __tablename__ = "workflow_executions"
    __table_args__ = (
        Index("ix_workflow_executions_organization_id_request_id", "organization_id", "request_id"),
        Index("ix_workflow_executions_organization_id_status", "organization_id", "status"),
    )

    organization_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("organizations.id", ondelete="CASCADE"), nullable=False
    )
    definition_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("workflow_definitions.id", ondelete="RESTRICT"), nullable=False
    )
    request_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("operation_requests.id", ondelete="CASCADE"), nullable=False
    )
    status: Mapped[ExecutionStatus] = mapped_column(
        enum_column(ExecutionStatus), nullable=False, default=ExecutionStatus.PENDING
    )
    current_step_index: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    context: Mapped[dict[str, Any]] = mapped_column(
        JSONB, nullable=False, default=dict, server_default=text("'{}'::jsonb")
    )
    outcome: Mapped[str | None] = mapped_column(String(40))  # completed | rejected | cancelled
    error: Mapped[str | None] = mapped_column(Text)
    retry_count: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    triggered_by_user_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("users.id", ondelete="SET NULL")
    )
    started_at: Mapped[datetime | None]
    finished_at: Mapped[datetime | None]

    definition: Mapped[WorkflowDefinition] = relationship(back_populates="executions")
    steps: Mapped[list[WorkflowStep]] = relationship(
        back_populates="execution", order_by="WorkflowStep.index", cascade="all, delete-orphan"
    )


class WorkflowStep(UUIDPrimaryKeyMixin, TimestampMixin, Base):
    __tablename__ = "workflow_steps"
    __table_args__ = (
        UniqueConstraint("execution_id", "index"),
        Index("ix_workflow_steps_organization_id_status", "organization_id", "status"),
    )

    organization_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("organizations.id", ondelete="CASCADE"), nullable=False
    )
    execution_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("workflow_executions.id", ondelete="CASCADE"), nullable=False
    )
    index: Mapped[int] = mapped_column(Integer, nullable=False)
    name: Mapped[str] = mapped_column(String(80), nullable=False)
    step_type: Mapped[StepType] = mapped_column(enum_column(StepType), nullable=False)
    status: Mapped[StepStatus] = mapped_column(
        enum_column(StepStatus), nullable=False, default=StepStatus.PENDING
    )
    idempotency_key: Mapped[str] = mapped_column(String(160), unique=True, nullable=False)
    input_ref: Mapped[dict[str, Any] | None] = mapped_column(JSONB)
    output_ref: Mapped[dict[str, Any] | None] = mapped_column(JSONB)
    error: Mapped[str | None] = mapped_column(Text)
    retry_count: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    started_at: Mapped[datetime | None]
    completed_at: Mapped[datetime | None]

    execution: Mapped[WorkflowExecution] = relationship(back_populates="steps")

"""Persisted AI calls: every proposal the model made, with usage and provenance."""

from __future__ import annotations

import uuid
from datetime import datetime
from enum import StrEnum
from typing import TYPE_CHECKING, Any

from sqlalchemy import ForeignKey, Index, Integer, String, Text, func
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.database.base import Base, UUIDPrimaryKeyMixin, enum_column

if TYPE_CHECKING:
    from app.modules.documents.models import Document


class ExtractionKind(StrEnum):
    DOCUMENT_CLASSIFICATION = "document_classification"
    DOCUMENT_EXTRACTION = "document_extraction"
    REQUEST_CLASSIFICATION = "request_classification"
    REQUEST_SUMMARY = "request_summary"
    MISSING_INFORMATION = "missing_information"
    VALIDATION_EXPLANATION = "validation_explanation"


class ExtractionStatus(StrEnum):
    SUCCEEDED = "succeeded"
    FAILED = "failed"


class AIExtraction(UUIDPrimaryKeyMixin, Base):
    __tablename__ = "ai_extractions"
    __table_args__ = (
        Index("ix_ai_extractions_organization_id_document_id", "organization_id", "document_id"),
        Index("ix_ai_extractions_organization_id_request_id", "organization_id", "request_id"),
    )

    organization_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("organizations.id", ondelete="CASCADE"), nullable=False
    )
    document_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("documents.id", ondelete="CASCADE")
    )
    request_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("operation_requests.id", ondelete="CASCADE")
    )
    kind: Mapped[ExtractionKind] = mapped_column(enum_column(ExtractionKind), nullable=False)
    status: Mapped[ExtractionStatus] = mapped_column(enum_column(ExtractionStatus), nullable=False)
    provider: Mapped[str] = mapped_column(String(40), nullable=False)
    model: Mapped[str] = mapped_column(String(120), nullable=False)
    prompt_version: Mapped[str] = mapped_column(String(40), nullable=False)
    input_tokens: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    output_tokens: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    latency_ms: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    attempts: Mapped[int] = mapped_column(Integer, nullable=False, default=1)
    result: Mapped[dict[str, Any] | None] = mapped_column(JSONB)
    raw_text: Mapped[str | None] = mapped_column(Text)
    error: Mapped[str | None] = mapped_column(Text)
    created_at: Mapped[datetime] = mapped_column(server_default=func.now(), nullable=False)

    document: Mapped[Document | None] = relationship(back_populates="extractions")

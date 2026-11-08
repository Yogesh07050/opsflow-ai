"""Uploaded documents and their processing state."""

from __future__ import annotations

import uuid
from datetime import datetime
from enum import StrEnum
from typing import TYPE_CHECKING, Any

from sqlalchemy import (
    BigInteger,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    LargeBinary,
    String,
    Text,
    func,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.time import utcnow
from app.database.base import Base, TimestampMixin, UUIDPrimaryKeyMixin, enum_column

if TYPE_CHECKING:
    from app.modules.ai.models import AIExtraction
    from app.modules.auth.models import User
    from app.modules.operations.models import OperationRequest


class DocumentType(StrEnum):
    INVOICE = "INVOICE"
    PURCHASE_QUOTATION = "PURCHASE_QUOTATION"
    EXPENSE_RECEIPT = "EXPENSE_RECEIPT"
    VENDOR_REGISTRATION = "VENDOR_REGISTRATION"
    SUPPORTING = "SUPPORTING"
    UNKNOWN = "UNKNOWN"


class ProcessingStatus(StrEnum):
    UPLOADED = "uploaded"
    QUEUED = "queued"
    PROCESSING = "processing"
    COMPLETED = "completed"
    FAILED = "failed"
    NEEDS_REVIEW = "needs_review"


class ExtractionMethod(StrEnum):
    PYMUPDF = "pymupdf"
    TESSERACT = "tesseract"
    PYMUPDF_AND_TESSERACT = "pymupdf+tesseract"
    NONE = "none"


class Document(UUIDPrimaryKeyMixin, TimestampMixin, Base):
    __tablename__ = "documents"
    __table_args__ = (
        Index("ix_documents_organization_id_request_id", "organization_id", "request_id"),
        Index("ix_documents_organization_id_sha256", "organization_id", "sha256"),
        Index("ix_documents_organization_id_created_at", "organization_id", "created_at"),
    )

    organization_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("organizations.id", ondelete="CASCADE"), nullable=False
    )
    request_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("operation_requests.id", ondelete="SET NULL")
    )
    uploaded_by_user_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("users.id", ondelete="RESTRICT"), nullable=False
    )
    document_type: Mapped[DocumentType] = mapped_column(
        enum_column(DocumentType), nullable=False, default=DocumentType.SUPPORTING
    )
    detected_document_type: Mapped[DocumentType | None] = mapped_column(enum_column(DocumentType))
    original_filename: Mapped[str] = mapped_column(String(255), nullable=False)
    content_type: Mapped[str] = mapped_column(String(100), nullable=False)
    size_bytes: Mapped[int] = mapped_column(BigInteger, nullable=False)
    sha256: Mapped[str] = mapped_column(String(64), nullable=False)
    storage_key: Mapped[str] = mapped_column(String(512), unique=True, nullable=False)

    processing_status: Mapped[ProcessingStatus] = mapped_column(
        enum_column(ProcessingStatus), nullable=False, default=ProcessingStatus.UPLOADED
    )
    extraction_method: Mapped[ExtractionMethod | None] = mapped_column(
        enum_column(ExtractionMethod)
    )
    extracted_text: Mapped[str | None] = mapped_column(Text)
    text_char_count: Mapped[int | None] = mapped_column(Integer)
    page_count: Mapped[int | None] = mapped_column(Integer)
    processing_error: Mapped[str | None] = mapped_column(Text)
    processing_attempts: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    processed_at: Mapped[datetime | None]
    # Latest analysis for the UI: {classification, extraction, normalized, review_reasons}.
    # Full provenance (tokens, raw output, failures) stays in ai_extractions.
    analysis: Mapped[dict[str, Any] | None] = mapped_column(JSONB)

    request: Mapped[OperationRequest | None] = relationship(back_populates="documents")
    uploaded_by: Mapped[User] = relationship(foreign_keys=[uploaded_by_user_id])
    extractions: Mapped[list[AIExtraction]] = relationship(
        back_populates="document", order_by="AIExtraction.created_at"
    )


class StoredObject(Base):
    """Document bytes kept in PostgreSQL when ``STORAGE_BACKEND=database`` (no bucket available).

    Keys are the same opaque ``storage_key`` values the S3 backend uses, so switching backends is a
    configuration change plus a one-off copy.
    """

    __tablename__ = "stored_objects"

    key: Mapped[str] = mapped_column(String(512), primary_key=True)
    content_type: Mapped[str] = mapped_column(String(100), nullable=False)
    size_bytes: Mapped[int] = mapped_column(BigInteger, nullable=False)
    data: Mapped[bytes] = mapped_column(LargeBinary, nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utcnow, server_default=func.now(), nullable=False
    )

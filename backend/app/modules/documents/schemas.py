from __future__ import annotations

import uuid
from datetime import datetime
from typing import Any

from pydantic import BaseModel, Field

from app.core.schemas import ORMModel, UserBrief
from app.modules.documents.models import DocumentType, ExtractionMethod, ProcessingStatus


class DocumentRead(ORMModel):
    id: uuid.UUID
    request_id: uuid.UUID | None
    document_type: DocumentType
    detected_document_type: DocumentType | None
    original_filename: str
    content_type: str
    size_bytes: int
    sha256: str
    processing_status: ProcessingStatus
    extraction_method: ExtractionMethod | None
    text_char_count: int | None
    page_count: int | None
    processing_error: str | None
    processing_attempts: int
    processed_at: datetime | None
    analysis: dict[str, Any] | None
    uploaded_by: UserBrief
    created_at: datetime
    updated_at: datetime


class DocumentTextRead(BaseModel):
    id: uuid.UUID
    extracted_text: str | None
    extraction_method: ExtractionMethod | None
    text_char_count: int | None


class DocumentFilters(BaseModel):
    request_id: uuid.UUID | None = None
    document_type: DocumentType | None = None
    processing_status: ProcessingStatus | None = None
    search: str | None = Field(default=None, max_length=100)

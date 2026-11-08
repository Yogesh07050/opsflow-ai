"""The document pipeline: storage → text (PyMuPDF/Tesseract) → AI classification + extraction."""

from __future__ import annotations

import asyncio
import logging
import time
import uuid

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import Settings, get_settings
from app.core.exceptions import AppError, NotFoundError
from app.core.time import utcnow
from app.modules.ai.exceptions import AIError
from app.modules.ai.schemas.documents import extraction_summary
from app.modules.ai.services.document_intelligence import DocumentIntelligenceService
from app.modules.ai.services.recording import AIRecorder
from app.modules.audit.events import AuditEntity, AuditEvent
from app.modules.audit.service import AuditService
from app.modules.documents.extraction import extract_text_async
from app.modules.documents.models import Document, ProcessingStatus
from app.modules.documents.storage import StorageBackend, StorageError, get_storage

logger = logging.getLogger(__name__)


class DocumentProcessingError(AppError):
    status_code = 502
    code = "document_processing_failed"

    def __init__(self, message: str, *, retryable: bool) -> None:
        super().__init__(message)
        self.retryable = retryable


class DocumentProcessor:
    def __init__(
        self,
        session: AsyncSession,
        *,
        settings: Settings | None = None,
        storage: StorageBackend | None = None,
        intelligence: DocumentIntelligenceService | None = None,
    ) -> None:
        self.session = session
        self.settings = settings or get_settings()
        self.storage = storage or get_storage(self.settings, session)
        self.intelligence = intelligence or DocumentIntelligenceService(
            AIRecorder(session, settings=self.settings)
        )
        self.audit = AuditService(session)

    async def process(self, document_id: uuid.UUID, *, force: bool = False) -> Document:
        document = (
            await self.session.execute(
                select(Document).where(Document.id == document_id).with_for_update()
            )
        ).scalar_one_or_none()
        if document is None:
            raise NotFoundError("Document not found", code="document_not_found")
        if (
            document.processing_status
            in (ProcessingStatus.COMPLETED, ProcessingStatus.NEEDS_REVIEW)
            and not force
        ):
            return document  # idempotent: a retried task must not redo completed work
        if document.processing_status == ProcessingStatus.PROCESSING and not force:
            # Another worker is on it (upload-triggered task vs. the workflow step). Wait for its
            # result instead of running the pipeline — and the AI calls — a second time.
            document = await self._wait_for_other_worker(document_id)
            if document.processing_status != ProcessingStatus.PROCESSING:
                return document
            logger.warning("Taking over stale processing of document %s", document_id)

        document.processing_status = ProcessingStatus.PROCESSING
        document.processing_attempts += 1
        document.processing_error = None
        await self.audit.record(
            event_type=AuditEvent.DOCUMENT_PROCESSING_STARTED,
            entity_type=AuditEntity.DOCUMENT,
            entity_id=document.id,
            organization_id=document.organization_id,
            details={
                "attempt": document.processing_attempts,
                "filename": document.original_filename,
            },
        )
        await self.session.commit()

        try:
            data = await self.storage.get(document.storage_key)
            extracted = await extract_text_async(data, document.content_type)
            document.extracted_text = extracted.text or None
            document.text_char_count = extracted.char_count
            document.page_count = extracted.page_count
            document.extraction_method = extracted.method

            if not extracted.text:
                document.processing_status = ProcessingStatus.NEEDS_REVIEW
                document.analysis = {
                    "review_reasons": [
                        "No text could be extracted from the file",
                        *extracted.warnings,
                    ]
                }
                document.processed_at = utcnow()
                await self._record_processed(document, ai_used=False)
                await self.session.commit()
                return document

            await self.audit.record(
                event_type=AuditEvent.AI_PROCESSING_STARTED,
                entity_type=AuditEntity.DOCUMENT,
                entity_id=document.id,
                organization_id=document.organization_id,
                details={"chars": extracted.char_count, "method": extracted.method.value},
            )
            result = await self.intelligence.analyse(document, extracted.text)
            document.detected_document_type = result.effective_type
            review_reasons = [*result.review_reasons, *extracted.warnings]
            document.analysis = {
                "classification": result.classification.model_dump(mode="json"),
                "extraction": extraction_summary(result.extraction),
                "normalized": result.normalized.as_json(),
                "review_reasons": review_reasons,
            }
            document.processing_status = (
                ProcessingStatus.NEEDS_REVIEW if review_reasons else ProcessingStatus.COMPLETED
            )
            document.processed_at = utcnow()
            await self.audit.record(
                event_type=AuditEvent.AI_EXTRACTION_COMPLETED,
                entity_type=AuditEntity.DOCUMENT,
                entity_id=document.id,
                organization_id=document.organization_id,
                details={
                    "detected_type": result.effective_type.value,
                    "fields": len(result.extraction.fields),
                    "missing_fields": result.extraction.missing_fields,
                    "review_reasons": review_reasons,
                },
            )
            await self._record_processed(document, ai_used=True)
            await self.session.commit()
            return document

        except (AIError, StorageError) as exc:
            await self._fail(
                document, f"{exc.code}: {exc.message}", AuditEvent.AI_PROCESSING_FAILED
            )
            raise DocumentProcessingError(exc.message, retryable=exc.retryable) from exc
        except AppError:
            raise
        except Exception as exc:
            logger.exception("Unexpected document processing failure for %s", document_id)
            await self._fail(
                document,
                f"unexpected_error: {exc.__class__.__name__}",
                AuditEvent.DOCUMENT_PROCESSING_FAILED,
            )
            raise DocumentProcessingError(
                "Unexpected error while processing the document", retryable=False
            ) from exc

    async def _record_processed(self, document: Document, *, ai_used: bool) -> None:
        await self.audit.record(
            event_type=AuditEvent.DOCUMENT_PROCESSED,
            entity_type=AuditEntity.DOCUMENT,
            entity_id=document.id,
            organization_id=document.organization_id,
            details={
                "status": document.processing_status.value,
                "method": document.extraction_method.value if document.extraction_method else None,
                "ai_used": ai_used,
            },
        )

    async def _wait_for_other_worker(self, document_id: uuid.UUID) -> Document:
        """Release our lock and poll until the other worker finishes (or the wait budget runs out)."""
        await self.session.rollback()
        deadline = time.monotonic() + self.settings.document_processing_wait_seconds
        while True:
            remaining = deadline - time.monotonic()
            if remaining <= 0:
                break
            await asyncio.sleep(min(2.0, remaining))
            current = (
                await self.session.execute(
                    select(Document)
                    .where(Document.id == document_id)
                    .execution_options(populate_existing=True)
                )
            ).scalar_one()
            if current.processing_status != ProcessingStatus.PROCESSING:
                return current
            await self.session.rollback()  # end the read transaction; keep polling
        document = (
            await self.session.execute(
                select(Document)
                .where(Document.id == document_id)
                .with_for_update()
                .execution_options(populate_existing=True)
            )
        ).scalar_one()
        return document

    async def _fail(self, document: Document, error: str, event: AuditEvent) -> None:
        document.processing_status = ProcessingStatus.FAILED
        document.processing_error = error[:4000]
        document.processed_at = utcnow()
        await self.audit.record(
            event_type=event,
            entity_type=AuditEntity.DOCUMENT,
            entity_id=document.id,
            organization_id=document.organization_id,
            details={"error": error[:500], "attempt": document.processing_attempts},
        )
        await self.session.commit()

"""Celery entry point for document processing."""

from __future__ import annotations

import logging
import uuid

from celery import shared_task
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.documents.processing import DocumentProcessingError, DocumentProcessor
from app.workers.runtime import run_async

logger = logging.getLogger(__name__)


@shared_task(
    name="documents.process_document",
    bind=True,
    max_retries=3,
    acks_late=True,
)
def process_document_task(self, document_id: str, force: bool = False) -> dict[str, str]:  # type: ignore[no-untyped-def]
    """Process one document. Transient failures (provider 5xx/429, storage hiccups) are retried."""

    async def _run(session: AsyncSession) -> dict[str, str]:
        document = await DocumentProcessor(session).process(uuid.UUID(document_id), force=force)
        return {"document_id": document_id, "status": document.processing_status.value}

    try:
        return run_async(_run)
    except DocumentProcessingError as exc:
        if exc.retryable and self.request.retries < self.max_retries:
            countdown = 15 * (2**self.request.retries)
            logger.warning("Retrying document %s in %ss: %s", document_id, countdown, exc.message)
            raise self.retry(exc=exc, countdown=countdown) from exc
        logger.error("Document %s failed permanently: %s", document_id, exc.message)
        return {"document_id": document_id, "status": "failed", "error": exc.message}

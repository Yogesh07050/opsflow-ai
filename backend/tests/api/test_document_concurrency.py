"""Two workers never process the same document twice."""

from __future__ import annotations

import uuid

from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import get_settings
from app.modules.documents.models import Document, ProcessingStatus
from app.modules.documents.processing import DocumentProcessor
from tests.fakes import QUOTATION_LINES, make_pdf, upload
from tests.flows import setup_team


async def test_a_completed_document_is_not_reprocessed(
    client_factory, fake_ai, db_session: AsyncSession
) -> None:  # type: ignore[no-untyped-def]
    team = await setup_team(client_factory)
    uploaded = await upload(
        team.employee.client, team.employee.token, data=make_pdf(QUOTATION_LINES)
    )
    document_id = uuid.UUID(uploaded.json()["id"])
    calls_before = len(fake_ai.calls)
    result = await DocumentProcessor(db_session).process(document_id)
    assert result.processing_status == ProcessingStatus.COMPLETED
    assert len(fake_ai.calls) == calls_before  # idempotent: no second round of AI calls


async def test_a_document_in_progress_is_waited_for_then_taken_over_if_stale(
    client_factory, fake_ai, db_session: AsyncSession
) -> None:  # type: ignore[no-untyped-def]
    team = await setup_team(client_factory)
    uploaded = await upload(
        team.employee.client, team.employee.token, data=make_pdf(QUOTATION_LINES)
    )
    document_id = uuid.UUID(uploaded.json()["id"])
    document = await db_session.get(Document, document_id)
    assert document is not None
    document.processing_status = ProcessingStatus.PROCESSING  # as if another worker had started
    await db_session.commit()

    settings = get_settings().model_copy(update={"document_processing_wait_seconds": 0.05})
    calls_before = len(fake_ai.calls)
    result = await DocumentProcessor(db_session, settings=settings).process(document_id)
    # The wait budget ran out, so this worker took over and finished the job exactly once.
    assert result.processing_status == ProcessingStatus.COMPLETED
    assert result.processing_attempts == 2
    assert len(fake_ai.calls) == calls_before + 2  # classification + extraction

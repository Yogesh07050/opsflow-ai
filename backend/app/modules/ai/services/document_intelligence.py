"""Document classification and structured extraction (proposals only; nothing is trusted here)."""

from __future__ import annotations

from dataclasses import dataclass

from app.modules.ai.models import ExtractionKind
from app.modules.ai.normalize import NormalizedDocument, normalize_extraction
from app.modules.ai.prompts.documents import (
    classification_input,
    classification_task,
    extraction_input,
    extraction_task,
)
from app.modules.ai.schemas import StructuredResult
from app.modules.ai.schemas.documents import (
    EXPECTED_FIELDS,
    IMPORTANT_FIELDS,
    DocumentClassification,
    DocumentExtraction,
)
from app.modules.ai.services.recording import AIRecorder
from app.modules.documents.models import Document, DocumentType

CLASSIFICATION_CONFIDENCE_FLOOR = 0.6


@dataclass
class DocumentIntelligenceResult:
    classification: DocumentClassification
    extraction: DocumentExtraction
    normalized: NormalizedDocument
    effective_type: DocumentType
    review_reasons: list[str]


class DocumentIntelligenceService:
    def __init__(self, recorder: AIRecorder) -> None:
        self.recorder = recorder

    async def classify(
        self, document: Document, text: str
    ) -> StructuredResult[DocumentClassification]:
        return await self.recorder.run(
            kind=ExtractionKind.DOCUMENT_CLASSIFICATION,
            organization_id=document.organization_id,
            document_id=document.id,
            request_id=document.request_id,
            schema=DocumentClassification,
            task=classification_task(),
            user_input=classification_input(
                document.original_filename, document.document_type, text
            ),
            max_tokens=400,
        )

    async def extract(
        self, document: Document, text: str, document_type: DocumentType
    ) -> StructuredResult[DocumentExtraction]:
        return await self.recorder.run(
            kind=ExtractionKind.DOCUMENT_EXTRACTION,
            organization_id=document.organization_id,
            document_id=document.id,
            request_id=document.request_id,
            schema=DocumentExtraction,
            task=extraction_task(document_type),
            user_input=extraction_input(document.original_filename, text),
            max_tokens=3000,
        )

    async def analyse(self, document: Document, text: str) -> DocumentIntelligenceResult:
        """Classify, then extract with the schema for the detected (or declared) type."""
        classification = (await self.classify(document, text)).data
        review_reasons: list[str] = []

        effective_type = classification.document_type
        if classification.confidence < CLASSIFICATION_CONFIDENCE_FLOOR:
            review_reasons.append(
                f"Low classification confidence ({classification.confidence:.2f}); "
                f"using the declared type {document.document_type.value}"
            )
            effective_type = document.document_type
        elif document.document_type not in (effective_type, DocumentType.SUPPORTING):
            review_reasons.append(
                f"Detected {effective_type.value} but it was uploaded as {document.document_type.value}"
            )
        if effective_type == DocumentType.UNKNOWN:
            effective_type = document.document_type
            review_reasons.append("The document could not be recognised as a business document")

        extraction = (await self.extract(document, text, effective_type)).data
        # The model must not drift to another schema: force the type we asked for.
        extraction.document_type = effective_type
        # Backfill expected fields the model omitted entirely so the UI shows them as missing.
        for name in EXPECTED_FIELDS[effective_type]:
            if name not in extraction.fields and name not in extraction.missing_fields:
                extraction.missing_fields.append(name)

        normalized = normalize_extraction(extraction)
        missing_important = [
            f
            for f in IMPORTANT_FIELDS[effective_type]
            if f in extraction.missing_fields
            or extraction.fields.get(f) is None
            or extraction.fields[f].value is None
        ]
        if missing_important:
            review_reasons.append(f"Important fields missing: {', '.join(missing_important)}")
        if normalized.unparseable_fields:
            review_reasons.append(f"Could not parse: {', '.join(normalized.unparseable_fields)}")
        if normalized.low_confidence_fields:
            review_reasons.append(f"Low confidence: {', '.join(normalized.low_confidence_fields)}")

        return DocumentIntelligenceResult(
            classification=classification,
            extraction=extraction,
            normalized=normalized,
            effective_type=effective_type,
            review_reasons=review_reasons,
        )

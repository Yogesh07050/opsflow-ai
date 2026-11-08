"""Request-level AI: classification, summary, missing information, validation explanations."""

from __future__ import annotations

from typing import Any

from app.modules.ai.models import ExtractionKind
from app.modules.ai.prompts.requests import (
    classification_task,
    missing_information_task,
    request_input,
    summary_task,
    validation_explanation_input,
    validation_explanation_task,
)
from app.modules.ai.schemas import StructuredResult
from app.modules.ai.schemas.requests import (
    MissingInformation,
    RequestClassification,
    RequestSummary,
    ValidationExplanation,
)
from app.modules.ai.services.recording import AIRecorder
from app.modules.documents.models import Document
from app.modules.operations.models import OperationRequest


def document_context(
    documents: list[Document], extractions: dict[Any, dict[str, Any]]
) -> list[dict[str, Any]]:
    """Facts the model may use about each document (already-extracted values, never raw secrets)."""
    context = []
    for document in documents:
        extraction = extractions.get(document.id) or {}
        fields = extraction.get("fields") or {}
        context.append(
            {
                "filename": document.original_filename,
                "document_type": document.document_type.value,
                "detected_type": document.detected_document_type.value
                if document.detected_document_type
                else None,
                "processing_status": document.processing_status.value,
                "extracted_fields": {name: item.get("value") for name, item in fields.items()},
            }
        )
    return context


class RequestIntelligenceService:
    def __init__(self, recorder: AIRecorder) -> None:
        self.recorder = recorder

    def _input(self, request: OperationRequest, documents: list[dict[str, Any]]) -> str:
        return request_input(
            request.request_type, request.title, request.description, request.data, documents
        )

    async def classify(
        self, request: OperationRequest, documents: list[dict[str, Any]]
    ) -> StructuredResult[RequestClassification]:
        return await self.recorder.run(
            kind=ExtractionKind.REQUEST_CLASSIFICATION,
            organization_id=request.organization_id,
            request_id=request.id,
            schema=RequestClassification,
            task=classification_task(),
            user_input=self._input(request, documents),
            max_tokens=400,
        )

    async def summarize(
        self, request: OperationRequest, documents: list[dict[str, Any]]
    ) -> StructuredResult[RequestSummary]:
        return await self.recorder.run(
            kind=ExtractionKind.REQUEST_SUMMARY,
            organization_id=request.organization_id,
            request_id=request.id,
            schema=RequestSummary,
            task=summary_task(),
            user_input=self._input(request, documents),
            max_tokens=700,
        )

    async def missing_information(
        self, request: OperationRequest, documents: list[dict[str, Any]]
    ) -> StructuredResult[MissingInformation]:
        return await self.recorder.run(
            kind=ExtractionKind.MISSING_INFORMATION,
            organization_id=request.organization_id,
            request_id=request.id,
            schema=MissingInformation,
            task=missing_information_task(),
            user_input=self._input(request, documents),
            max_tokens=700,
        )

    async def explain_validation(
        self, request: OperationRequest, issues: list[dict[str, Any]], policy_hints: dict[str, Any]
    ) -> StructuredResult[ValidationExplanation]:
        return await self.recorder.run(
            kind=ExtractionKind.VALIDATION_EXPLANATION,
            organization_id=request.organization_id,
            request_id=request.id,
            schema=ValidationExplanation,
            task=validation_explanation_task(),
            user_input=validation_explanation_input(request.title, issues, policy_hints),
            max_tokens=600,
        )

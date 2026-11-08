from __future__ import annotations

import uuid
from typing import Annotated, Any
from urllib.parse import quote

from fastapi import APIRouter, File, Form, Query, Response, UploadFile, status
from fastapi.responses import StreamingResponse

from app.api.deps import CurrentOrg, DbSession, SettingsDep
from app.core.exceptions import ValidationFailedError
from app.core.pagination import Page, PageParamsDep
from app.core.schemas import ErrorResponse
from app.modules.documents.models import DocumentType, ProcessingStatus
from app.modules.documents.schemas import DocumentFilters, DocumentRead, DocumentTextRead
from app.modules.documents.service import DocumentService

router = APIRouter(prefix="/documents", tags=["documents"])

_ERRORS: dict[int | str, dict[str, Any]] = {
    401: {"model": ErrorResponse},
    403: {"model": ErrorResponse},
    404: {"model": ErrorResponse},
    409: {"model": ErrorResponse},
    422: {"model": ErrorResponse},
}


@router.post(
    "/upload",
    response_model=DocumentRead,
    status_code=status.HTTP_201_CREATED,
    responses=_ERRORS,
    summary="Upload a PDF/PNG/JPEG into private storage and queue processing",
)
async def upload_document(
    ctx: CurrentOrg,
    db: DbSession,
    settings: SettingsDep,
    file: Annotated[UploadFile, File(description="PDF, PNG or JPEG up to 20 MB")],
    document_type: Annotated[DocumentType, Form()] = DocumentType.SUPPORTING,
    request_id: Annotated[uuid.UUID | None, Form()] = None,
) -> DocumentRead:
    data = await file.read(settings.max_upload_bytes + 1)
    if len(data) > settings.max_upload_bytes:
        raise ValidationFailedError("The file exceeds the upload limit", code="file_too_large")
    document = await DocumentService(db, settings=settings).upload(
        ctx,
        filename=file.filename or "upload",
        declared_type=file.content_type,
        data=data,
        document_type=document_type,
        request_id=request_id,
    )
    return DocumentRead.model_validate(document)


@router.get("", response_model=Page[DocumentRead], responses=_ERRORS, summary="Document library")
async def list_documents(
    ctx: CurrentOrg,
    db: DbSession,
    params: PageParamsDep,
    request_id: uuid.UUID | None = None,
    document_type: DocumentType | None = None,
    processing_status: ProcessingStatus | None = None,
    search: Annotated[str | None, Query(max_length=100)] = None,
) -> Page[DocumentRead]:
    filters = DocumentFilters(
        request_id=request_id,
        document_type=document_type,
        processing_status=processing_status,
        search=search,
    )
    items, total = await DocumentService(db).list(ctx, filters, params)
    return Page.build([DocumentRead.model_validate(d) for d in items], total, params)


@router.get(
    "/{document_id}",
    response_model=DocumentRead,
    responses=_ERRORS,
    summary="Document metadata and analysis",
)
async def get_document(document_id: uuid.UUID, ctx: CurrentOrg, db: DbSession) -> DocumentRead:
    return DocumentRead.model_validate(await DocumentService(db).get(ctx, document_id))


@router.get(
    "/{document_id}/text",
    response_model=DocumentTextRead,
    responses=_ERRORS,
    summary="Extracted text",
)
async def get_document_text(
    document_id: uuid.UUID, ctx: CurrentOrg, db: DbSession
) -> DocumentTextRead:
    document = await DocumentService(db).get(ctx, document_id)
    return DocumentTextRead(
        id=document.id,
        extracted_text=document.extracted_text,
        extraction_method=document.extraction_method,
        text_char_count=document.text_char_count,
    )


@router.get("/{document_id}/download", responses=_ERRORS, summary="Download the original file")
async def download_document(
    document_id: uuid.UUID, ctx: CurrentOrg, db: DbSession
) -> StreamingResponse:
    document, data = await DocumentService(db).download(ctx, document_id)
    filename = quote(document.original_filename)
    return StreamingResponse(
        iter([data]),
        media_type=document.content_type,
        headers={
            "Content-Disposition": f"inline; filename*=UTF-8''{filename}",
            "Content-Length": str(len(data)),
            "X-Content-Type-Options": "nosniff",
            "Cache-Control": "private, max-age=0",
        },
    )


@router.post(
    "/{document_id}/process",
    response_model=DocumentRead,
    responses=_ERRORS,
    summary="Re-run processing",
)
async def reprocess_document(
    document_id: uuid.UUID, ctx: CurrentOrg, db: DbSession
) -> DocumentRead:
    document = await DocumentService(db).reprocess(ctx, document_id)
    return DocumentRead.model_validate(await DocumentService(db).get(ctx, document.id))


@router.delete(
    "/{document_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    responses=_ERRORS,
    summary="Delete a document",
)
async def delete_document(document_id: uuid.UUID, ctx: CurrentOrg, db: DbSession) -> Response:
    await DocumentService(db).delete(ctx, document_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)

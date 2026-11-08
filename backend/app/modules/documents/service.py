"""Upload, list, download, delete and (re)process documents — always organisation-scoped."""

from __future__ import annotations

import builtins
import hashlib
import re
import uuid
from collections.abc import Sequence

from sqlalchemy import func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.api.deps import OrgContext
from app.core.config import Settings, get_settings
from app.core.exceptions import InvalidStateError, NotFoundError, PermissionDeniedError
from app.core.pagination import PageParams, paginate_statement
from app.core.permissions import Permission
from app.modules.audit.events import AuditEntity, AuditEvent
from app.modules.audit.service import AuditService
from app.modules.documents.models import Document, DocumentType, ProcessingStatus
from app.modules.documents.schemas import DocumentFilters
from app.modules.documents.storage import StorageBackend, get_storage
from app.modules.documents.validation import validate_upload
from app.modules.operations.models import EDITABLE_STATUSES, OperationRequest
from app.workers.dispatch import dispatch_document_processing

_SAFE_NAME = re.compile(r"[^A-Za-z0-9._-]+")


class DocumentService:
    def __init__(
        self,
        session: AsyncSession,
        *,
        settings: Settings | None = None,
        storage: StorageBackend | None = None,
    ) -> None:
        self.session = session
        self.settings = settings or get_settings()
        self.storage = storage or get_storage(self.settings, session)
        self.audit = AuditService(session)

    # ── Access helpers ───────────────────────────────────────────────────────
    def _visible_filter(self, ctx: OrgContext):  # type: ignore[no-untyped-def]
        """Employees see their own uploads and documents on their own requests."""
        if ctx.has(Permission.DOCUMENTS_VIEW_ALL):
            return Document.organization_id == ctx.organization_id
        return (Document.organization_id == ctx.organization_id) & or_(
            Document.uploaded_by_user_id == ctx.user.id,
            Document.request_id.in_(
                select(OperationRequest.id).where(
                    OperationRequest.organization_id == ctx.organization_id,
                    OperationRequest.submitted_by_user_id == ctx.user.id,
                )
            ),
        )

    async def _load_request_for_attach(
        self, ctx: OrgContext, request_id: uuid.UUID
    ) -> OperationRequest:
        request = (
            await self.session.execute(
                select(OperationRequest).where(
                    OperationRequest.id == request_id,
                    OperationRequest.organization_id == ctx.organization_id,
                )
            )
        ).scalar_one_or_none()
        if request is None:
            raise NotFoundError("Request not found", code="request_not_found")
        if request.submitted_by_user_id != ctx.user.id and not ctx.has(Permission.REQUESTS_MANAGE):
            raise PermissionDeniedError("You cannot attach documents to this request")
        if request.status not in EDITABLE_STATUSES:
            raise InvalidStateError(
                f"Documents cannot be added while the request is {request.status.value}",
                code="request_not_editable",
            )
        return request

    # ── Commands ─────────────────────────────────────────────────────────────
    async def upload(
        self,
        ctx: OrgContext,
        *,
        filename: str,
        declared_type: str | None,
        data: bytes,
        document_type: DocumentType,
        request_id: uuid.UUID | None,
    ) -> Document:
        validated = validate_upload(filename, declared_type, data)
        if request_id is not None:
            await self._load_request_for_attach(ctx, request_id)

        sha256 = hashlib.sha256(data).hexdigest()
        safe_name = _SAFE_NAME.sub("-", validated.filename)[:120]
        storage_key = f"{ctx.organization_id}/{uuid.uuid4().hex}/{safe_name}"
        await self.storage.put(storage_key, data, validated.content_type)

        document = Document(
            organization_id=ctx.organization_id,
            request_id=request_id,
            uploaded_by_user_id=ctx.user.id,
            document_type=document_type,
            original_filename=validated.filename,
            content_type=validated.content_type,
            size_bytes=validated.size_bytes,
            sha256=sha256,
            storage_key=storage_key,
            processing_status=ProcessingStatus.QUEUED,
            page_count=validated.page_count,
        )
        self.session.add(document)
        await self.session.flush()
        await self.audit.record(
            event_type=AuditEvent.DOCUMENT_UPLOADED,
            entity_type=AuditEntity.DOCUMENT,
            entity_id=document.id,
            organization_id=ctx.organization_id,
            actor_user_id=ctx.user.id,
            details={
                "filename": document.original_filename,
                "document_type": document_type.value,
                "size_bytes": document.size_bytes,
                "request_id": str(request_id) if request_id else None,
            },
        )
        await self.session.commit()
        await dispatch_document_processing(self.session, document.id)
        await self.session.refresh(document, attribute_names=["uploaded_by"])
        return document

    async def get(self, ctx: OrgContext, document_id: uuid.UUID) -> Document:
        document = (
            await self.session.execute(
                select(Document)
                .options(selectinload(Document.uploaded_by))
                .where(Document.id == document_id, self._visible_filter(ctx))
            )
        ).scalar_one_or_none()
        if document is None:
            raise NotFoundError("Document not found", code="document_not_found")
        return document

    async def list(
        self, ctx: OrgContext, filters: DocumentFilters, params: PageParams
    ) -> tuple[list[Document], int]:
        stmt = (
            select(Document)
            .options(selectinload(Document.uploaded_by))
            .where(self._visible_filter(ctx))
            .order_by(Document.created_at.desc())
        )
        if filters.request_id:
            stmt = stmt.where(Document.request_id == filters.request_id)
        if filters.document_type:
            stmt = stmt.where(Document.document_type == filters.document_type)
        if filters.processing_status:
            stmt = stmt.where(Document.processing_status == filters.processing_status)
        if filters.search:
            stmt = stmt.where(
                func.lower(Document.original_filename).like(f"%{filters.search.lower()}%")
            )
        return await paginate_statement(self.session, stmt, params)

    async def download(self, ctx: OrgContext, document_id: uuid.UUID) -> tuple[Document, bytes]:
        document = await self.get(ctx, document_id)
        data = await self.storage.get(document.storage_key)
        return document, data

    async def reprocess(self, ctx: OrgContext, document_id: uuid.UUID) -> Document:
        document = await self.get(ctx, document_id)
        if document.uploaded_by_user_id != ctx.user.id and not ctx.has(Permission.REQUESTS_MANAGE):
            raise PermissionDeniedError("You cannot reprocess this document")
        if document.processing_status == ProcessingStatus.PROCESSING:
            raise InvalidStateError(
                "The document is already being processed", code="document_processing"
            )
        document.processing_status = ProcessingStatus.QUEUED
        await self.session.commit()
        await dispatch_document_processing(self.session, document.id, force=True)
        await self.session.refresh(document)
        return document

    async def delete(self, ctx: OrgContext, document_id: uuid.UUID) -> None:
        document = await self.get(ctx, document_id)
        if document.uploaded_by_user_id != ctx.user.id and not ctx.has(Permission.REQUESTS_MANAGE):
            raise PermissionDeniedError("You cannot delete this document")
        if document.request_id is not None:
            request = await self.session.get(OperationRequest, document.request_id)
            if request is not None and request.status not in EDITABLE_STATUSES:
                raise InvalidStateError(
                    "Documents attached to a submitted request cannot be deleted",
                    code="request_not_editable",
                )
        await self.storage.delete(document.storage_key)
        await self.audit.record(
            event_type=AuditEvent.DOCUMENT_DELETED,
            entity_type=AuditEntity.DOCUMENT,
            entity_id=document.id,
            organization_id=ctx.organization_id,
            actor_user_id=ctx.user.id,
            details={"filename": document.original_filename},
        )
        await self.session.delete(document)
        await self.session.commit()

    async def attach_to_request(
        self, ctx: OrgContext, request: OperationRequest, document_ids: Sequence[uuid.UUID]
    ) -> builtins.list[Document]:
        """Link previously uploaded documents to a request (used on create/update)."""
        if not document_ids:
            return []
        documents = (
            (
                await self.session.execute(
                    select(Document).where(
                        Document.id.in_(list(document_ids)),
                        Document.organization_id == ctx.organization_id,
                    )
                )
            )
            .scalars()
            .all()
        )
        found = {d.id for d in documents}
        missing = [str(i) for i in document_ids if i not in found]
        if missing:
            raise NotFoundError(
                "Some documents were not found", code="document_not_found", details={"ids": missing}
            )
        for document in documents:
            if document.request_id not in (None, request.id):
                raise InvalidStateError(
                    f"{document.original_filename} is already attached to another request",
                    code="document_already_attached",
                )
            if document.uploaded_by_user_id != ctx.user.id and not ctx.has(
                Permission.REQUESTS_MANAGE
            ):
                raise PermissionDeniedError("You can only attach documents you uploaded")
            document.request_id = request.id
        await self.session.flush()
        return list(documents)

    async def for_request(self, request_id: uuid.UUID) -> builtins.list[Document]:
        return list(
            (
                await self.session.execute(
                    select(Document)
                    .options(selectinload(Document.uploaded_by))
                    .where(Document.request_id == request_id)
                    .order_by(Document.created_at.asc())
                )
            )
            .scalars()
            .all()
        )

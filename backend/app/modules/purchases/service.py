"""Purchase register."""

from __future__ import annotations

import uuid
from decimal import Decimal
from typing import Any

from sqlalchemy import func, or_, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import OrgContext
from app.core.exceptions import InvalidStateError, NotFoundError
from app.core.pagination import PageParams, paginate_statement
from app.core.permissions import Permission
from app.core.time import utcnow
from app.modules.audit.events import AuditEntity, AuditEvent
from app.modules.audit.service import AuditService
from app.modules.operations.models import OperationRequest
from app.modules.organizations.models import Organization
from app.modules.purchases.models import PurchaseRecord, PurchaseStatus

_ALLOWED_STATUS_CHANGES: dict[PurchaseStatus, frozenset[PurchaseStatus]] = {
    PurchaseStatus.APPROVED: frozenset({PurchaseStatus.ORDERED, PurchaseStatus.CANCELLED}),
    PurchaseStatus.ORDERED: frozenset({PurchaseStatus.RECEIVED, PurchaseStatus.CANCELLED}),
    PurchaseStatus.RECEIVED: frozenset(),
    PurchaseStatus.CANCELLED: frozenset(),
}


class PurchaseService:
    def __init__(self, session: AsyncSession) -> None:
        self.session = session
        self.audit = AuditService(session)

    async def _next_reference(self, organization_id: uuid.UUID) -> str:
        number = (
            await self.session.execute(
                update(Organization)
                .where(Organization.id == organization_id)
                .values(purchase_counter=Organization.purchase_counter + 1)
                .returning(Organization.purchase_counter)
            )
        ).scalar_one()
        return f"PO-{number:04d}"

    async def create_from_request(
        self, request: OperationRequest, approvals: list[dict[str, Any]], *, idempotency_key: str
    ) -> PurchaseRecord:
        existing = (
            await self.session.execute(
                select(PurchaseRecord).where(PurchaseRecord.idempotency_key == idempotency_key)
            )
        ).scalar_one_or_none()
        if existing is not None:
            return existing
        data = request.data
        record = PurchaseRecord(
            organization_id=request.organization_id,
            request_id=request.id,
            reference=await self._next_reference(request.organization_id),
            title=request.title,
            description=data.get("business_justification"),
            vendor_name=data.get("vendor_name"),
            amount=Decimal(str(data["estimated_amount"])),
            currency=data["currency"],
            category=data.get("category"),
            line_items=list(data.get("items") or []),
            requested_by_user_id=request.submitted_by_user_id,
            approvals=approvals,
            approved_at=request.decided_at or utcnow(),
            status=PurchaseStatus.APPROVED,
            idempotency_key=idempotency_key,
        )
        self.session.add(record)
        await self.session.flush()
        await self.audit.record(
            event_type=AuditEvent.PURCHASE_RECORD_CREATED,
            entity_type=AuditEntity.PURCHASE_RECORD,
            entity_id=record.id,
            organization_id=request.organization_id,
            details={
                "reference": record.reference,
                "request_id": str(request.id),
                "request_reference": request.reference,
                "amount": str(record.amount),
            },
        )
        return record

    def _visibility(self, ctx: OrgContext):  # type: ignore[no-untyped-def]
        base = PurchaseRecord.organization_id == ctx.organization_id
        if ctx.has(Permission.PURCHASES_VIEW_ALL):
            return base
        return base & (PurchaseRecord.requested_by_user_id == ctx.user.id)

    async def list(
        self,
        ctx: OrgContext,
        params: PageParams,
        *,
        status: PurchaseStatus | None = None,
        search: str | None = None,
    ) -> tuple[list[PurchaseRecord], int]:
        stmt = (
            select(PurchaseRecord)
            .where(self._visibility(ctx))
            .order_by(PurchaseRecord.created_at.desc())
        )
        if status:
            stmt = stmt.where(PurchaseRecord.status == status)
        if search:
            pattern = f"%{search.lower()}%"
            stmt = stmt.where(
                or_(
                    func.lower(PurchaseRecord.reference).like(pattern),
                    func.lower(PurchaseRecord.title).like(pattern),
                    func.lower(PurchaseRecord.vendor_name).like(pattern),
                )
            )
        return await paginate_statement(self.session, stmt, params)

    async def get(self, ctx: OrgContext, record_id: uuid.UUID) -> PurchaseRecord:
        record = (
            await self.session.execute(
                select(PurchaseRecord).where(PurchaseRecord.id == record_id, self._visibility(ctx))
            )
        ).scalar_one_or_none()
        if record is None:
            raise NotFoundError("Purchase record not found", code="purchase_not_found")
        return record

    async def set_status(
        self, ctx: OrgContext, record_id: uuid.UUID, status: PurchaseStatus
    ) -> PurchaseRecord:
        record = await self.get(ctx, record_id)
        if status not in _ALLOWED_STATUS_CHANGES[record.status]:
            raise InvalidStateError(
                f"A purchase in status {record.status.value} cannot move to {status.value}",
                code="invalid_transition",
            )
        previous = record.status
        record.status = status
        await self.audit.record(
            event_type=AuditEvent.PURCHASE_RECORD_UPDATED,
            entity_type=AuditEntity.PURCHASE_RECORD,
            entity_id=record.id,
            organization_id=ctx.organization_id,
            actor_user_id=ctx.user.id,
            details={"reference": record.reference, "from": previous.value, "to": status.value},
        )
        await self.session.commit()
        return record

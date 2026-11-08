"""Vendor register."""

from __future__ import annotations

import uuid
from typing import Any

from sqlalchemy import func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import OrgContext
from app.core.exceptions import NotFoundError
from app.core.pagination import PageParams, paginate_statement
from app.modules.audit.events import AuditEntity, AuditEvent
from app.modules.audit.service import AuditService
from app.modules.operations.models import OperationRequest
from app.modules.vendors.models import Vendor, VendorStatus
from app.modules.vendors.normalize import normalize_email, normalize_name, normalize_registration


class VendorService:
    def __init__(self, session: AsyncSession) -> None:
        self.session = session
        self.audit = AuditService(session)

    async def create_from_request(
        self, request: OperationRequest, *, idempotency_key: str
    ) -> Vendor:
        existing = (
            await self.session.execute(
                select(Vendor).where(Vendor.idempotency_key == idempotency_key)
            )
        ).scalar_one_or_none()
        if existing is not None:
            return existing
        data: dict[str, Any] = request.data
        vendor = Vendor(
            organization_id=request.organization_id,
            legal_name=data["legal_name"],
            normalized_name=normalize_name(data["legal_name"]),
            trading_name=data.get("trading_name"),
            registration_number=data.get("registration_number"),
            normalized_registration_number=normalize_registration(data.get("registration_number")),
            tax_id=data.get("tax_id"),
            country=data.get("country"),
            category=data.get("category"),
            contact_name=data.get("contact_name"),
            contact_email=normalize_email(data.get("contact_email")),
            contact_phone=data.get("contact_phone"),
            address=data.get("address"),
            website=data.get("website"),
            payment_terms=data.get("payment_terms"),
            status=VendorStatus.ACTIVE,
            details={"services_description": data.get("services_description")},
            source_request_id=request.id,
            created_by_user_id=request.submitted_by_user_id,
            idempotency_key=idempotency_key,
        )
        self.session.add(vendor)
        await self.session.flush()
        await self.audit.record(
            event_type=AuditEvent.VENDOR_CREATED,
            entity_type=AuditEntity.VENDOR,
            entity_id=vendor.id,
            organization_id=request.organization_id,
            details={
                "legal_name": vendor.legal_name,
                "request_id": str(request.id),
                "request_reference": request.reference,
            },
        )
        return vendor

    async def list(
        self,
        ctx: OrgContext,
        params: PageParams,
        *,
        status: VendorStatus | None = None,
        search: str | None = None,
    ) -> tuple[list[Vendor], int]:
        stmt = (
            select(Vendor)
            .where(Vendor.organization_id == ctx.organization_id)
            .order_by(Vendor.legal_name.asc())
        )
        if status:
            stmt = stmt.where(Vendor.status == status)
        if search:
            pattern = f"%{search.lower()}%"
            stmt = stmt.where(
                or_(
                    func.lower(Vendor.legal_name).like(pattern),
                    func.lower(Vendor.trading_name).like(pattern),
                    func.lower(Vendor.contact_email).like(pattern),
                    func.lower(Vendor.registration_number).like(pattern),
                )
            )
        return await paginate_statement(self.session, stmt, params)

    async def get(self, ctx: OrgContext, vendor_id: uuid.UUID) -> Vendor:
        vendor = (
            await self.session.execute(
                select(Vendor).where(
                    Vendor.id == vendor_id, Vendor.organization_id == ctx.organization_id
                )
            )
        ).scalar_one_or_none()
        if vendor is None:
            raise NotFoundError("Vendor not found", code="vendor_not_found")
        return vendor

    async def set_status(
        self, ctx: OrgContext, vendor_id: uuid.UUID, status: VendorStatus
    ) -> Vendor:
        vendor = await self.get(ctx, vendor_id)
        previous = vendor.status
        vendor.status = status
        await self.audit.record(
            event_type=AuditEvent.VENDOR_UPDATED,
            entity_type=AuditEntity.VENDOR,
            entity_id=vendor.id,
            organization_id=ctx.organization_id,
            actor_user_id=ctx.user.id,
            details={"legal_name": vendor.legal_name, "from": previous.value, "to": status.value},
        )
        await self.session.commit()
        return vendor

"""Expense register."""

from __future__ import annotations

import uuid
from datetime import date
from decimal import Decimal
from typing import Any

from sqlalchemy import func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import OrgContext
from app.core.exceptions import InvalidStateError, NotFoundError
from app.core.pagination import PageParams, paginate_statement
from app.core.permissions import Permission
from app.core.time import utcnow
from app.modules.audit.events import AuditEntity, AuditEvent
from app.modules.audit.service import AuditService
from app.modules.documents.models import Document, DocumentType
from app.modules.expenses.models import Expense, ExpenseStatus
from app.modules.operations.models import OperationRequest


class ExpenseService:
    def __init__(self, session: AsyncSession) -> None:
        self.session = session
        self.audit = AuditService(session)

    async def create_from_request(
        self, request: OperationRequest, approvals: list[dict[str, Any]], *, idempotency_key: str
    ) -> Expense:
        existing = (
            await self.session.execute(
                select(Expense).where(Expense.idempotency_key == idempotency_key)
            )
        ).scalar_one_or_none()
        if existing is not None:
            return existing
        data = request.data
        receipt = (
            await self.session.execute(
                select(Document)
                .where(Document.request_id == request.id)
                .order_by(
                    (Document.detected_document_type == DocumentType.EXPENSE_RECEIPT).desc(),
                    (Document.document_type == DocumentType.EXPENSE_RECEIPT).desc(),
                    Document.created_at.asc(),
                )
                .limit(1)
            )
        ).scalar_one_or_none()
        approver = approvals[-1] if approvals else None
        expense = Expense(
            organization_id=request.organization_id,
            request_id=request.id,
            reference=request.reference,
            employee_user_id=request.submitted_by_user_id,
            merchant=data["merchant"],
            expense_date=date.fromisoformat(data["expense_date"]),
            amount=Decimal(str(data["amount"])),
            currency=data["currency"],
            tax_amount=Decimal(str(data["tax_amount"]))
            if data.get("tax_amount") is not None
            else None,
            category=data.get("category"),
            payment_method=data.get("payment_method"),
            notes=data.get("notes"),
            receipt_document_id=receipt.id if receipt else None,
            receipt_sha256=receipt.sha256 if receipt else None,
            status=ExpenseStatus.RECORDED,
            approved_by_user_id=uuid.UUID(approver["user_id"])
            if approver and approver.get("user_id")
            else None,
            approved_at=request.decided_at or utcnow(),
            idempotency_key=idempotency_key,
        )
        self.session.add(expense)
        await self.session.flush()
        await self.audit.record(
            event_type=AuditEvent.EXPENSE_RECORDED,
            entity_type=AuditEntity.EXPENSE,
            entity_id=expense.id,
            organization_id=request.organization_id,
            details={
                "reference": expense.reference,
                "request_id": str(request.id),
                "amount": str(expense.amount),
                "merchant": expense.merchant,
            },
        )
        return expense

    def _visibility(self, ctx: OrgContext):  # type: ignore[no-untyped-def]
        base = Expense.organization_id == ctx.organization_id
        if ctx.has(Permission.EXPENSES_VIEW_ALL):
            return base
        return base & (Expense.employee_user_id == ctx.user.id)

    async def list(
        self,
        ctx: OrgContext,
        params: PageParams,
        *,
        status: ExpenseStatus | None = None,
        search: str | None = None,
        date_from: date | None = None,
        date_to: date | None = None,
    ) -> tuple[list[Expense], int]:
        stmt = (
            select(Expense)
            .where(self._visibility(ctx))
            .order_by(Expense.expense_date.desc(), Expense.created_at.desc())
        )
        if status:
            stmt = stmt.where(Expense.status == status)
        if date_from:
            stmt = stmt.where(Expense.expense_date >= date_from)
        if date_to:
            stmt = stmt.where(Expense.expense_date <= date_to)
        if search:
            pattern = f"%{search.lower()}%"
            stmt = stmt.where(
                or_(
                    func.lower(Expense.merchant).like(pattern),
                    func.lower(Expense.reference).like(pattern),
                )
            )
        return await paginate_statement(self.session, stmt, params)

    async def get(self, ctx: OrgContext, expense_id: uuid.UUID) -> Expense:
        expense = (
            await self.session.execute(
                select(Expense).where(Expense.id == expense_id, self._visibility(ctx))
            )
        ).scalar_one_or_none()
        if expense is None:
            raise NotFoundError("Expense not found", code="expense_not_found")
        return expense

    async def mark_reimbursed(self, ctx: OrgContext, expense_id: uuid.UUID) -> Expense:
        """Finance records that a reimbursement happened outside OpsFlow. Nothing is transferred here."""
        expense = await self.get(ctx, expense_id)
        if expense.status == ExpenseStatus.REIMBURSED:
            raise InvalidStateError(
                "This expense is already marked as reimbursed", code="already_reimbursed"
            )
        expense.status = ExpenseStatus.REIMBURSED
        expense.reimbursed_at = utcnow()
        expense.reimbursed_by_user_id = ctx.user.id
        await self.audit.record(
            event_type=AuditEvent.EXPENSE_UPDATED,
            entity_type=AuditEntity.EXPENSE,
            entity_id=expense.id,
            organization_id=ctx.organization_id,
            actor_user_id=ctx.user.id,
            details={"reference": expense.reference, "status": "REIMBURSED"},
        )
        await self.session.commit()
        return expense

    async def totals(self, ctx: OrgContext) -> dict[str, Any]:
        rows = (
            await self.session.execute(
                select(Expense.status, func.count(), func.coalesce(func.sum(Expense.amount), 0))
                .where(self._visibility(ctx))
                .group_by(Expense.status)
            )
        ).all()
        return {
            status.value: {"count": int(count), "amount": str(total)}
            for status, count, total in rows
        }

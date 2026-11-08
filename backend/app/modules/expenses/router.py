from __future__ import annotations

import uuid
from datetime import date
from typing import Annotated, Any

from fastapi import APIRouter, Depends, Query

from app.api.deps import CurrentOrg, DbSession, OrgContext, require_permissions
from app.core.pagination import Page, PageParamsDep
from app.core.permissions import Permission
from app.core.schemas import ErrorResponse
from app.modules.expenses.models import ExpenseStatus
from app.modules.expenses.schemas import ExpenseRead
from app.modules.expenses.service import ExpenseService

router = APIRouter(prefix="/expenses", tags=["expenses"])
_ERRORS: dict[int | str, dict[str, Any]] = {
    401: {"model": ErrorResponse},
    403: {"model": ErrorResponse},
    404: {"model": ErrorResponse},
}
ManageRequests = Annotated[OrgContext, Depends(require_permissions(Permission.REQUESTS_MANAGE))]


@router.get("", response_model=Page[ExpenseRead], responses=_ERRORS, summary="Expense register")
async def list_expenses(
    ctx: CurrentOrg,
    db: DbSession,
    params: PageParamsDep,
    status_filter: Annotated[ExpenseStatus | None, Query(alias="status")] = None,
    search: Annotated[str | None, Query(max_length=100)] = None,
    date_from: date | None = None,
    date_to: date | None = None,
) -> Page[ExpenseRead]:
    items, total = await ExpenseService(db).list(
        ctx, params, status=status_filter, search=search, date_from=date_from, date_to=date_to
    )
    return Page.build([ExpenseRead.model_validate(e) for e in items], total, params)


@router.get("/totals", responses=_ERRORS, summary="Totals by status (visible scope)")
async def expense_totals(ctx: CurrentOrg, db: DbSession) -> dict[str, Any]:
    return await ExpenseService(db).totals(ctx)


@router.get("/{expense_id}", response_model=ExpenseRead, responses=_ERRORS, summary="Expense")
async def get_expense(expense_id: uuid.UUID, ctx: CurrentOrg, db: DbSession) -> ExpenseRead:
    return ExpenseRead.model_validate(await ExpenseService(db).get(ctx, expense_id))


@router.post(
    "/{expense_id}/reimbursed",
    response_model=ExpenseRead,
    responses=_ERRORS,
    summary="Record that finance reimbursed the expense",
)
async def mark_reimbursed(expense_id: uuid.UUID, ctx: ManageRequests, db: DbSession) -> ExpenseRead:
    return ExpenseRead.model_validate(await ExpenseService(db).mark_reimbursed(ctx, expense_id))

from __future__ import annotations

import uuid
from typing import Annotated, Any

from fastapi import APIRouter, Depends, Query

from app.api.deps import CurrentOrg, DbSession, OrgContext, require_permissions
from app.core.pagination import Page, PageParamsDep
from app.core.permissions import Permission
from app.core.schemas import ErrorResponse
from app.modules.purchases.models import PurchaseStatus
from app.modules.purchases.schemas import PurchaseRecordRead, PurchaseStatusUpdate
from app.modules.purchases.service import PurchaseService

router = APIRouter(prefix="/purchases", tags=["purchases"])
_ERRORS: dict[int | str, dict[str, Any]] = {
    401: {"model": ErrorResponse},
    403: {"model": ErrorResponse},
    404: {"model": ErrorResponse},
}
ManageRequests = Annotated[OrgContext, Depends(require_permissions(Permission.REQUESTS_MANAGE))]


@router.get(
    "", response_model=Page[PurchaseRecordRead], responses=_ERRORS, summary="Purchase register"
)
async def list_purchases(
    ctx: CurrentOrg,
    db: DbSession,
    params: PageParamsDep,
    status_filter: Annotated[PurchaseStatus | None, Query(alias="status")] = None,
    search: Annotated[str | None, Query(max_length=100)] = None,
) -> Page[PurchaseRecordRead]:
    items, total = await PurchaseService(db).list(ctx, params, status=status_filter, search=search)
    return Page.build([PurchaseRecordRead.model_validate(r) for r in items], total, params)


@router.get(
    "/{record_id}", response_model=PurchaseRecordRead, responses=_ERRORS, summary="Purchase record"
)
async def get_purchase(record_id: uuid.UUID, ctx: CurrentOrg, db: DbSession) -> PurchaseRecordRead:
    return PurchaseRecordRead.model_validate(await PurchaseService(db).get(ctx, record_id))


@router.patch(
    "/{record_id}/status",
    response_model=PurchaseRecordRead,
    responses=_ERRORS,
    summary="Mark ordered / received / cancelled",
)
async def update_purchase_status(
    record_id: uuid.UUID, payload: PurchaseStatusUpdate, ctx: ManageRequests, db: DbSession
) -> PurchaseRecordRead:
    return PurchaseRecordRead.model_validate(
        await PurchaseService(db).set_status(ctx, record_id, payload.status)
    )

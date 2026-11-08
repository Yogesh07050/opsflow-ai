from __future__ import annotations

import uuid
from typing import Annotated, Any

from fastapi import APIRouter, Depends, Query

from app.api.deps import DbSession, OrgContext, require_permissions
from app.core.pagination import Page, PageParamsDep
from app.core.permissions import Permission
from app.core.schemas import ErrorResponse
from app.modules.vendors.models import VendorStatus
from app.modules.vendors.schemas import VendorRead, VendorStatusUpdate
from app.modules.vendors.service import VendorService

router = APIRouter(prefix="/vendors", tags=["vendors"])
_ERRORS: dict[int | str, dict[str, Any]] = {
    401: {"model": ErrorResponse},
    403: {"model": ErrorResponse},
    404: {"model": ErrorResponse},
}
ViewVendors = Annotated[OrgContext, Depends(require_permissions(Permission.VENDORS_VIEW))]
ManageVendors = Annotated[OrgContext, Depends(require_permissions(Permission.VENDORS_MANAGE))]


@router.get("", response_model=Page[VendorRead], responses=_ERRORS, summary="Vendor register")
async def list_vendors(
    ctx: ViewVendors,
    db: DbSession,
    params: PageParamsDep,
    status_filter: Annotated[VendorStatus | None, Query(alias="status")] = None,
    search: Annotated[str | None, Query(max_length=100)] = None,
) -> Page[VendorRead]:
    items, total = await VendorService(db).list(ctx, params, status=status_filter, search=search)
    return Page.build([VendorRead.model_validate(v) for v in items], total, params)


@router.get("/{vendor_id}", response_model=VendorRead, responses=_ERRORS, summary="Vendor")
async def get_vendor(vendor_id: uuid.UUID, ctx: ViewVendors, db: DbSession) -> VendorRead:
    return VendorRead.model_validate(await VendorService(db).get(ctx, vendor_id))


@router.patch(
    "/{vendor_id}/status",
    response_model=VendorRead,
    responses=_ERRORS,
    summary="Activate / deactivate a vendor",
)
async def update_vendor_status(
    vendor_id: uuid.UUID, payload: VendorStatusUpdate, ctx: ManageVendors, db: DbSession
) -> VendorRead:
    return VendorRead.model_validate(
        await VendorService(db).set_status(ctx, vendor_id, payload.status)
    )

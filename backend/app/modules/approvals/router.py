from __future__ import annotations

import uuid
from typing import Annotated, Any

from fastapi import APIRouter, Depends, Query

from app.api.deps import CurrentOrg, DbSession, OrgContext, SettingsDep, require_permissions
from app.core.pagination import Page, PageParamsDep
from app.core.permissions import Permission
from app.core.schemas import ErrorResponse
from app.modules.approvals.models import ApprovalRequest, ApprovalStatus
from app.modules.approvals.schemas import (
    ApprovalListItem,
    ApprovalRead,
    CommentPayload,
    DecisionPayload,
    InfoRequestPayload,
    RejectPayload,
)
from app.modules.approvals.service import ApprovalService

router = APIRouter(prefix="/approvals", tags=["approvals"])
_ERRORS: dict[int | str, dict[str, Any]] = {
    401: {"model": ErrorResponse},
    403: {"model": ErrorResponse},
    404: {"model": ErrorResponse},
    409: {"model": ErrorResponse},
    422: {"model": ErrorResponse},
}
Decider = Annotated[OrgContext, Depends(require_permissions(Permission.APPROVALS_DECIDE))]


def _item(service: ApprovalService, ctx: OrgContext, approval: ApprovalRequest) -> ApprovalListItem:
    model = ApprovalListItem.model_validate(approval)
    model.can_decide = service.can_decide(ctx, approval)
    return model


def _read(service: ApprovalService, ctx: OrgContext, approval: ApprovalRequest) -> ApprovalRead:
    model = ApprovalRead.model_validate(approval)
    model.can_decide = service.can_decide(ctx, approval)
    return model


@router.get("", response_model=Page[ApprovalListItem], responses=_ERRORS, summary="Approval inbox")
async def list_approvals(
    ctx: CurrentOrg,
    db: DbSession,
    params: PageParamsDep,
    status_filter: Annotated[ApprovalStatus | None, Query(alias="status")] = None,
    mine: bool = False,
    request_id: uuid.UUID | None = None,
) -> Page[ApprovalListItem]:
    service = ApprovalService(db)
    items, total = await service.list(
        ctx, params, status=status_filter, mine=mine, request_id=request_id
    )
    return Page.build([_item(service, ctx, a) for a in items], total, params)


@router.get("/pending-count", responses=_ERRORS, summary="Pending approvals visible to the caller")
async def pending_count(ctx: CurrentOrg, db: DbSession) -> dict[str, int]:
    return {"pending": await ApprovalService(db).pending_count(ctx)}


@router.get(
    "/{approval_id}",
    response_model=ApprovalRead,
    responses=_ERRORS,
    summary="Approval detail with history",
)
async def get_approval(approval_id: uuid.UUID, ctx: CurrentOrg, db: DbSession) -> ApprovalRead:
    service = ApprovalService(db)
    return _read(service, ctx, await service.get(ctx, approval_id))


@router.post(
    "/{approval_id}/approve", response_model=ApprovalRead, responses=_ERRORS, summary="Approve"
)
async def approve(
    approval_id: uuid.UUID,
    ctx: Decider,
    db: DbSession,
    settings: SettingsDep,
    payload: DecisionPayload | None = None,
) -> ApprovalRead:
    service = ApprovalService(db, settings=settings)
    approval = await service.approve(ctx, approval_id, payload.comment if payload else None)
    return _read(service, ctx, approval)


@router.post(
    "/{approval_id}/reject",
    response_model=ApprovalRead,
    responses=_ERRORS,
    summary="Reject (reason required)",
)
async def reject(
    approval_id: uuid.UUID,
    payload: RejectPayload,
    ctx: Decider,
    db: DbSession,
    settings: SettingsDep,
) -> ApprovalRead:
    service = ApprovalService(db, settings=settings)
    return _read(service, ctx, await service.reject(ctx, approval_id, payload.reason))


@router.post(
    "/{approval_id}/request-information",
    response_model=ApprovalRead,
    responses=_ERRORS,
    summary="Ask the submitter for more information",
)
async def request_information(
    approval_id: uuid.UUID,
    payload: InfoRequestPayload,
    ctx: Decider,
    db: DbSession,
    settings: SettingsDep,
) -> ApprovalRead:
    service = ApprovalService(db, settings=settings)
    return _read(service, ctx, await service.request_information(ctx, approval_id, payload.message))


@router.post(
    "/{approval_id}/comments",
    response_model=ApprovalRead,
    responses=_ERRORS,
    summary="Add a comment",
)
async def add_comment(
    approval_id: uuid.UUID, payload: CommentPayload, ctx: CurrentOrg, db: DbSession
) -> ApprovalRead:
    service = ApprovalService(db)
    return _read(service, ctx, await service.comment(ctx, approval_id, payload.comment))

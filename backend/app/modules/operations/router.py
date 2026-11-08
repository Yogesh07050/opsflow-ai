from __future__ import annotations

import uuid
from datetime import date
from typing import Annotated, Any

from fastapi import APIRouter, Depends, Query, status

from app.api.deps import (
    CurrentOrg,
    DbSession,
    OrgContext,
    RequestMetaDep,
    SettingsDep,
    require_permissions,
)
from app.core.pagination import Page, PageParamsDep
from app.core.permissions import Permission
from app.core.schemas import ErrorResponse
from app.modules.audit.events import AuditEntity, AuditEvent
from app.modules.audit.service import AuditService
from app.modules.operations.models import (
    OperationRequest,
    RequestPriority,
    RequestStatus,
    RequestType,
)
from app.modules.operations.policies import OrganizationPolicies, dump_policies
from app.modules.operations.schemas import (
    CancelRequestPayload,
    InformationRequestPayload,
    RequestCreate,
    RequestFilters,
    RequestListItem,
    RequestRead,
    RequestTimeline,
    RequestUpdate,
    ResubmitRequest,
)
from app.modules.operations.service import OperationService
from app.modules.organizations.models import Organization

router = APIRouter(prefix="/operations", tags=["operations"])
policies_router = APIRouter(prefix="/organizations/current/policies", tags=["organizations"])

_ERRORS: dict[int | str, dict[str, Any]] = {
    401: {"model": ErrorResponse},
    403: {"model": ErrorResponse},
    404: {"model": ErrorResponse},
    409: {"model": ErrorResponse},
    422: {"model": ErrorResponse},
}

CanCreate = Annotated[OrgContext, Depends(require_permissions(Permission.REQUESTS_CREATE))]
ManagePolicies = Annotated[OrgContext, Depends(require_permissions(Permission.POLICIES_MANAGE))]


def _read(service: OperationService, ctx: OrgContext, request: OperationRequest) -> RequestRead:
    model = RequestRead.model_validate(request)
    model.allowed_actions = service.allowed_actions(ctx, request)
    return model


@router.post(
    "",
    response_model=RequestRead,
    status_code=status.HTTP_201_CREATED,
    responses=_ERRORS,
    summary="Create a request",
)
async def create_request(
    payload: RequestCreate, ctx: CanCreate, db: DbSession, settings: SettingsDep
) -> RequestRead:
    service = OperationService(db, settings=settings)
    return _read(service, ctx, await service.create(ctx, payload))


@router.get("", response_model=Page[RequestListItem], responses=_ERRORS, summary="List requests")
async def list_requests(
    ctx: CurrentOrg,
    db: DbSession,
    params: PageParamsDep,
    request_type: RequestType | None = None,
    status_filter: Annotated[RequestStatus | None, Query(alias="status")] = None,
    priority: RequestPriority | None = None,
    search: Annotated[str | None, Query(max_length=100)] = None,
    created_from: date | None = None,
    created_to: date | None = None,
    mine: bool = False,
) -> Page[RequestListItem]:
    filters = RequestFilters(
        request_type=request_type,
        status=status_filter,
        priority=priority,
        search=search,
        created_from=created_from,
        created_to=created_to,
        mine=mine,
    )
    items, total = await OperationService(db).list(ctx, filters, params)
    return Page.build([RequestListItem.model_validate(r) for r in items], total, params)


@router.get(
    "/{request_id}", response_model=RequestRead, responses=_ERRORS, summary="Request detail"
)
async def get_request(request_id: uuid.UUID, ctx: CurrentOrg, db: DbSession) -> RequestRead:
    service = OperationService(db)
    return _read(service, ctx, await service.get(ctx, request_id))


@router.patch(
    "/{request_id}",
    response_model=RequestRead,
    responses=_ERRORS,
    summary="Edit a draft or a request awaiting information",
)
async def update_request(
    request_id: uuid.UUID, payload: RequestUpdate, ctx: CurrentOrg, db: DbSession
) -> RequestRead:
    service = OperationService(db)
    return _read(service, ctx, await service.update(ctx, request_id, payload))


@router.post(
    "/{request_id}/submit",
    response_model=RequestRead,
    responses=_ERRORS,
    summary="Submit a draft (starts the workflow)",
)
async def submit_request(
    request_id: uuid.UUID, ctx: CurrentOrg, db: DbSession, settings: SettingsDep
) -> RequestRead:
    service = OperationService(db, settings=settings)
    return _read(service, ctx, await service.submit(ctx, request_id))


@router.post(
    "/{request_id}/resubmit",
    response_model=RequestRead,
    responses=_ERRORS,
    summary="Answer an information request and resubmit",
)
async def resubmit_request(
    request_id: uuid.UUID,
    payload: ResubmitRequest,
    ctx: CurrentOrg,
    db: DbSession,
    settings: SettingsDep,
) -> RequestRead:
    service = OperationService(db, settings=settings)
    return _read(service, ctx, await service.resubmit(ctx, request_id, payload))


@router.post(
    "/{request_id}/cancel",
    response_model=RequestRead,
    responses=_ERRORS,
    summary="Cancel a request",
)
async def cancel_request(
    request_id: uuid.UUID,
    ctx: CurrentOrg,
    db: DbSession,
    settings: SettingsDep,
    payload: CancelRequestPayload | None = None,
) -> RequestRead:
    service = OperationService(db, settings=settings)
    return _read(
        service, ctx, await service.cancel(ctx, request_id, payload or CancelRequestPayload())
    )


@router.post(
    "/{request_id}/request-information",
    response_model=RequestRead,
    responses=_ERRORS,
    summary="Send the request back to the submitter with a question",
)
async def request_information(
    request_id: uuid.UUID,
    payload: InformationRequestPayload,
    ctx: CurrentOrg,
    db: DbSession,
    settings: SettingsDep,
) -> RequestRead:
    service = OperationService(db, settings=settings)
    return _read(service, ctx, await service.request_information(ctx, request_id, payload))


@router.get(
    "/{request_id}/timeline",
    response_model=RequestTimeline,
    responses=_ERRORS,
    summary="Execution timeline",
)
async def request_timeline(
    request_id: uuid.UUID, ctx: CurrentOrg, db: DbSession
) -> RequestTimeline:
    entries = await OperationService(db).timeline(ctx, request_id)
    return RequestTimeline(request_id=request_id, entries=entries)


# ── Policies ─────────────────────────────────────────────────────────────────
@policies_router.get(
    "",
    response_model=OrganizationPolicies,
    responses=_ERRORS,
    summary="Business policies (thresholds, limits)",
)
async def get_policies(ctx: CurrentOrg, db: DbSession) -> OrganizationPolicies:
    return await OperationService(db).policies(ctx.organization_id)


@policies_router.put(
    "",
    response_model=OrganizationPolicies,
    responses=_ERRORS,
    summary="Replace the business policies",
)
async def put_policies(
    payload: OrganizationPolicies, ctx: ManagePolicies, db: DbSession, meta: RequestMetaDep
) -> OrganizationPolicies:
    organization = await db.get(Organization, ctx.organization_id)
    assert organization is not None
    organization.policies = dump_policies(payload)
    await AuditService(db).record(
        event_type=AuditEvent.POLICIES_UPDATED,
        entity_type=AuditEntity.ORGANIZATION,
        entity_id=organization.id,
        organization_id=organization.id,
        actor_user_id=ctx.user.id,
        details={
            "purchase_tiers": [
                {
                    "max_amount": str(t.max_amount) if t.max_amount is not None else None,
                    "roles": [r.value for r in t.roles],
                }
                for t in payload.purchase.approval_tiers
            ],
            "expense_max_amount": str(payload.expense.max_amount),
        },
        ip_address=meta.ip_address,
    )
    await db.commit()
    return payload

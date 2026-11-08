from __future__ import annotations

import uuid
from typing import Annotated

from fastapi import APIRouter, Query

from app.api.deps import CurrentOrg, DbSession
from app.core.pagination import Page, PageParamsDep
from app.core.permissions import Permission
from app.core.schemas import ErrorResponse
from app.modules.audit.schemas import AuditLogRead
from app.modules.audit.service import AuditService

router = APIRouter(prefix="/audit-logs", tags=["audit"])


@router.get(
    "",
    response_model=Page[AuditLogRead],
    responses={401: {"model": ErrorResponse}, 403: {"model": ErrorResponse}},
    summary="Audit trail of the active organisation",
    description=(
        "Roles with the `audit:view` permission see every event in the organisation; "
        "other members only see events they performed themselves."
    ),
)
async def list_audit_logs(
    ctx: CurrentOrg,
    db: DbSession,
    params: PageParamsDep,
    event_type: Annotated[str | None, Query(max_length=100)] = None,
    entity_type: Annotated[str | None, Query(max_length=100)] = None,
    entity_id: uuid.UUID | None = None,
    actor_user_id: uuid.UUID | None = None,
) -> Page[AuditLogRead]:
    if not ctx.has(Permission.AUDIT_VIEW):
        actor_user_id = ctx.user.id  # tenants' employees only ever see their own trail
    items, total = await AuditService(db).list_for_organization(
        ctx.organization_id,
        params,
        actor_user_id=actor_user_id,
        event_type=event_type,
        entity_type=entity_type,
        entity_id=entity_id,
    )
    return Page.build([AuditLogRead.model_validate(i) for i in items], total, params)

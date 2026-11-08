from __future__ import annotations

import uuid
from typing import Annotated, Any

from fastapi import APIRouter, Depends, Query

from app.api.deps import CurrentOrg, DbSession, OrgContext, SettingsDep, require_permissions
from app.core.pagination import Page, PageParamsDep
from app.core.permissions import Permission
from app.core.schemas import ErrorResponse
from app.modules.operations.models import OperationRequest
from app.modules.workflows.models import ExecutionStatus, WorkflowExecution
from app.modules.workflows.schemas import (
    ExecutionListItem,
    ExecutionRead,
    RequestBrief,
    WorkflowDefinitionRead,
    WorkflowDefinitionUpdate,
)
from app.modules.workflows.service import WorkflowService

workflows_router = APIRouter(prefix="/workflows", tags=["workflows"])
executions_router = APIRouter(prefix="/executions", tags=["workflows"])

_ERRORS: dict[int | str, dict[str, Any]] = {
    401: {"model": ErrorResponse},
    403: {"model": ErrorResponse},
    404: {"model": ErrorResponse},
    409: {"model": ErrorResponse},
}
ViewWorkflows = Annotated[OrgContext, Depends(require_permissions(Permission.WORKFLOWS_VIEW))]
ManageWorkflows = Annotated[OrgContext, Depends(require_permissions(Permission.WORKFLOWS_MANAGE))]
ManageRequests = Annotated[OrgContext, Depends(require_permissions(Permission.REQUESTS_MANAGE))]


def _execution[T: ExecutionListItem](
    model: type[T], execution: WorkflowExecution, request: OperationRequest
) -> T:
    payload = {name: getattr(execution, name) for name in model.model_fields if name != "request"}
    payload["request"] = RequestBrief.model_validate(request)
    return model.model_validate(payload)


@workflows_router.get(
    "", response_model=list[WorkflowDefinitionRead], responses=_ERRORS, summary="Workflow templates"
)
async def list_definitions(ctx: ViewWorkflows, db: DbSession) -> list[WorkflowDefinitionRead]:
    return [
        WorkflowDefinitionRead.model_validate(d)
        for d in await WorkflowService(db).list_definitions(ctx)
    ]


@workflows_router.get(
    "/{definition_id}",
    response_model=WorkflowDefinitionRead,
    responses=_ERRORS,
    summary="Workflow template",
)
async def get_definition(
    definition_id: uuid.UUID, ctx: ViewWorkflows, db: DbSession
) -> WorkflowDefinitionRead:
    return WorkflowDefinitionRead.model_validate(
        await WorkflowService(db).get_definition(ctx, definition_id)
    )


@workflows_router.patch(
    "/{definition_id}",
    response_model=WorkflowDefinitionRead,
    responses=_ERRORS,
    summary="Rename / enable / disable a template",
)
async def update_definition(
    definition_id: uuid.UUID, payload: WorkflowDefinitionUpdate, ctx: ManageWorkflows, db: DbSession
) -> WorkflowDefinitionRead:
    return WorkflowDefinitionRead.model_validate(
        await WorkflowService(db).update_definition(ctx, definition_id, payload)
    )


@executions_router.get(
    "", response_model=Page[ExecutionListItem], responses=_ERRORS, summary="Execution history"
)
async def list_executions(
    ctx: CurrentOrg,
    db: DbSession,
    params: PageParamsDep,
    status_filter: Annotated[ExecutionStatus | None, Query(alias="status")] = None,
    request_id: uuid.UUID | None = None,
) -> Page[ExecutionListItem]:
    rows, total = await WorkflowService(db).list_executions(
        ctx, params, status=status_filter, request_id=request_id
    )
    return Page.build([_execution(ExecutionListItem, e, r) for e, r in rows], total, params)


@executions_router.get(
    "/{execution_id}",
    response_model=ExecutionRead,
    responses=_ERRORS,
    summary="Execution with steps",
)
async def get_execution(execution_id: uuid.UUID, ctx: CurrentOrg, db: DbSession) -> ExecutionRead:
    execution, request = await WorkflowService(db).get_execution(ctx, execution_id)
    return _execution(ExecutionRead, execution, request)


@executions_router.post(
    "/{execution_id}/retry",
    response_model=ExecutionRead,
    responses=_ERRORS,
    summary="Retry a failed execution from the failed step",
)
async def retry_execution(
    execution_id: uuid.UUID, ctx: ManageRequests, db: DbSession, settings: SettingsDep
) -> ExecutionRead:
    execution, request = await WorkflowService(db, settings=settings).retry(ctx, execution_id)
    return _execution(ExecutionRead, execution, request)

"""Read side of workflows (definitions, executions) and the admin retry command."""

from __future__ import annotations

import uuid

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.api.deps import OrgContext
from app.core.config import Settings, get_settings
from app.core.exceptions import InvalidStateError, NotFoundError
from app.core.pagination import PageParams
from app.core.permissions import Permission
from app.modules.audit.events import AuditEntity, AuditEvent
from app.modules.audit.service import AuditService
from app.modules.operations.models import OperationRequest
from app.modules.workflows.definitions import ensure_default_definitions
from app.modules.workflows.engine import WorkflowEngine
from app.modules.workflows.models import ExecutionStatus, WorkflowDefinition, WorkflowExecution
from app.modules.workflows.schemas import WorkflowDefinitionUpdate


class WorkflowService:
    def __init__(self, session: AsyncSession, *, settings: Settings | None = None) -> None:
        self.session = session
        self.settings = settings or get_settings()
        self.audit = AuditService(session)

    # ── Definitions ──────────────────────────────────────────────────────────
    async def list_definitions(self, ctx: OrgContext) -> list[WorkflowDefinition]:
        await ensure_default_definitions(self.session, ctx.organization_id)
        await self.session.commit()
        return list(
            (
                await self.session.execute(
                    select(WorkflowDefinition)
                    .where(WorkflowDefinition.organization_id == ctx.organization_id)
                    .order_by(
                        WorkflowDefinition.request_type.asc(), WorkflowDefinition.version.desc()
                    )
                )
            )
            .scalars()
            .all()
        )

    async def get_definition(self, ctx: OrgContext, definition_id: uuid.UUID) -> WorkflowDefinition:
        definition = (
            await self.session.execute(
                select(WorkflowDefinition).where(
                    WorkflowDefinition.id == definition_id,
                    WorkflowDefinition.organization_id == ctx.organization_id,
                )
            )
        ).scalar_one_or_none()
        if definition is None:
            raise NotFoundError("Workflow definition not found", code="workflow_not_found")
        return definition

    async def update_definition(
        self, ctx: OrgContext, definition_id: uuid.UUID, payload: WorkflowDefinitionUpdate
    ) -> WorkflowDefinition:
        definition = await self.get_definition(ctx, definition_id)
        changes = payload.model_dump(exclude_none=True)
        if changes.get("is_active") is False and definition.is_active:
            others = (
                await self.session.execute(
                    select(func.count())
                    .select_from(WorkflowDefinition)
                    .where(
                        WorkflowDefinition.organization_id == ctx.organization_id,
                        WorkflowDefinition.request_type == definition.request_type,
                        WorkflowDefinition.is_active.is_(True),
                        WorkflowDefinition.id != definition.id,
                    )
                )
            ).scalar_one()
            if others == 0:
                raise InvalidStateError(
                    "This is the only active workflow for "
                    f"{definition.request_type.value.replace('_', ' ').lower()} requests; "
                    "new requests would have nothing to run",
                    code="last_active_workflow",
                )
        for key, value in changes.items():
            setattr(definition, key, value)
        if changes:
            await self.audit.record(
                event_type=AuditEvent.WORKFLOW_DEFINITION_UPDATED,
                entity_type=AuditEntity.WORKFLOW_DEFINITION,
                entity_id=definition.id,
                organization_id=ctx.organization_id,
                actor_user_id=ctx.user.id,
                details={"key": definition.key, **changes},
            )
        await self.session.commit()
        return definition

    # ── Executions ───────────────────────────────────────────────────────────
    def _base(self):  # type: ignore[no-untyped-def]
        return select(WorkflowExecution).options(
            selectinload(WorkflowExecution.definition),
            selectinload(WorkflowExecution.steps),
        )

    def _visibility(self, ctx: OrgContext):  # type: ignore[no-untyped-def]
        base = WorkflowExecution.organization_id == ctx.organization_id
        if ctx.has(Permission.WORKFLOWS_VIEW):
            return base
        return base & WorkflowExecution.request_id.in_(
            select(OperationRequest.id).where(OperationRequest.submitted_by_user_id == ctx.user.id)
        )

    async def list_executions(
        self,
        ctx: OrgContext,
        params: PageParams,
        *,
        status: ExecutionStatus | None = None,
        request_id: uuid.UUID | None = None,
    ) -> tuple[list[tuple[WorkflowExecution, OperationRequest]], int]:
        stmt = (
            select(WorkflowExecution, OperationRequest)
            .join(OperationRequest, OperationRequest.id == WorkflowExecution.request_id)
            .options(
                selectinload(WorkflowExecution.definition), selectinload(WorkflowExecution.steps)
            )
            .where(self._visibility(ctx))
            .order_by(WorkflowExecution.created_at.desc())
        )
        if status:
            stmt = stmt.where(WorkflowExecution.status == status)
        if request_id:
            stmt = stmt.where(WorkflowExecution.request_id == request_id)
        from sqlalchemy import func

        total = int(
            (
                await self.session.execute(
                    select(func.count()).select_from(stmt.order_by(None).subquery())
                )
            ).scalar_one()
        )
        rows = (
            await self.session.execute(stmt.offset(params.offset).limit(params.page_size))
        ).all()
        return [(execution, request) for execution, request in rows], total

    async def get_execution(
        self, ctx: OrgContext, execution_id: uuid.UUID
    ) -> tuple[WorkflowExecution, OperationRequest]:
        row = (
            await self.session.execute(
                select(WorkflowExecution, OperationRequest)
                .join(OperationRequest, OperationRequest.id == WorkflowExecution.request_id)
                .options(
                    selectinload(WorkflowExecution.definition),
                    selectinload(WorkflowExecution.steps),
                )
                .where(WorkflowExecution.id == execution_id, self._visibility(ctx))
            )
        ).first()
        if row is None:
            raise NotFoundError("Workflow execution not found", code="execution_not_found")
        return row[0], row[1]

    async def retry(
        self, ctx: OrgContext, execution_id: uuid.UUID
    ) -> tuple[WorkflowExecution, OperationRequest]:
        await self.get_execution(ctx, execution_id)
        await WorkflowEngine(self.session, settings=self.settings).retry(
            execution_id, actor_user_id=ctx.user.id
        )
        return await self.get_execution(ctx, execution_id)

"""Deterministic workflow engine.

An execution walks the ordered steps of a definition. Each step is recorded before it runs,
commits when it finishes, and carries an idempotency key, so a retried task or a second worker
picking up the same execution never repeats completed work. Human steps park the execution in
``WAITING``; decisions resume it through ``dispatch_execution``.
"""

from __future__ import annotations

import logging
import uuid
from dataclasses import dataclass, field
from typing import Any, Literal

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.core.config import Settings, get_settings
from app.core.exceptions import AppError, InvalidStateError, NotFoundError
from app.core.time import utcnow
from app.modules.audit.events import AuditEntity, AuditEvent
from app.modules.audit.service import AuditService
from app.modules.operations.models import OperationRequest, RequestStatus
from app.modules.operations.transitions import transition
from app.modules.workflows.definitions import active_definition
from app.modules.workflows.models import (
    ExecutionStatus,
    StepStatus,
    StepType,
    WorkflowDefinition,
    WorkflowExecution,
    WorkflowStep,
)
from app.workers.dispatch import dispatch_execution

logger = logging.getLogger(__name__)

ACTIVE_EXECUTION_STATUSES = (
    ExecutionStatus.PENDING,
    ExecutionStatus.RUNNING,
    ExecutionStatus.WAITING,
)


class WorkflowStepError(AppError):
    """A step failed; ``retryable`` tells the task layer whether to retry automatically."""

    status_code = 500
    code = "workflow_step_failed"

    def __init__(self, message: str, *, retryable: bool) -> None:
        super().__init__(message)
        self.retryable = retryable


@dataclass
class StepResult:
    status: Literal["completed", "waiting", "stop"]
    output: dict[str, Any] = field(default_factory=dict)
    outcome: str | None = None  # for "stop": rejected | cancelled


@dataclass
class StepContext:
    session: AsyncSession
    settings: Settings
    execution: WorkflowExecution
    step: WorkflowStep
    request: OperationRequest
    config: dict[str, Any]
    engine: WorkflowEngine


class WorkflowEngine:
    def __init__(self, session: AsyncSession, *, settings: Settings | None = None) -> None:
        self.session = session
        self.settings = settings or get_settings()
        self.audit = AuditService(session)

    # ── Lifecycle ────────────────────────────────────────────────────────────
    async def start(
        self, request: OperationRequest, *, actor_user_id: uuid.UUID | None
    ) -> WorkflowExecution:
        await self._cancel_active(
            request, reason="superseded by a new submission", actor_user_id=actor_user_id
        )
        definition = await active_definition(
            self.session, request.organization_id, request.request_type
        )
        execution = WorkflowExecution(
            organization_id=request.organization_id,
            definition_id=definition.id,
            request_id=request.id,
            status=ExecutionStatus.PENDING,
            context={"approval_tiers": [], "approval_roles": [], "status_before_failure": None},
            triggered_by_user_id=actor_user_id,
        )
        self.session.add(execution)
        await self.session.flush()
        for index, spec in enumerate(definition.steps):
            self.session.add(
                WorkflowStep(
                    organization_id=request.organization_id,
                    execution_id=execution.id,
                    index=index,
                    name=spec["name"],
                    step_type=StepType(spec["type"]),
                    status=StepStatus.PENDING,
                    idempotency_key=f"{execution.id}:{index}:{spec['name']}",
                    input_ref={"config": spec.get("config") or {}},
                )
            )
        request.current_execution_id = execution.id
        await self.audit.record(
            event_type=AuditEvent.WORKFLOW_STARTED,
            entity_type=AuditEntity.WORKFLOW_EXECUTION,
            entity_id=execution.id,
            organization_id=request.organization_id,
            actor_user_id=actor_user_id,
            details={
                "request_id": str(request.id),
                "reference": request.reference,
                "definition": definition.key,
            },
        )
        await self.session.commit()
        await dispatch_execution(self.session, execution.id)
        return execution

    async def _load(
        self, execution_id: uuid.UUID
    ) -> tuple[WorkflowExecution, OperationRequest, WorkflowDefinition]:
        execution = (
            await self.session.execute(
                select(WorkflowExecution)
                .options(
                    selectinload(WorkflowExecution.steps),
                    selectinload(WorkflowExecution.definition),
                )
                .where(WorkflowExecution.id == execution_id)
                .with_for_update(of=WorkflowExecution)
            )
        ).scalar_one_or_none()
        if execution is None:
            raise NotFoundError("Workflow execution not found", code="execution_not_found")
        request = (
            await self.session.execute(
                select(OperationRequest)
                .options(selectinload(OperationRequest.submitted_by))
                .where(OperationRequest.id == execution.request_id)
                .with_for_update(of=OperationRequest)
            )
        ).scalar_one()
        return execution, request, execution.definition

    async def run(self, execution_id: uuid.UUID) -> WorkflowExecution:
        from app.modules.workflows.handlers import HANDLERS

        execution, request, _definition = await self._load(execution_id)
        if execution.status in (
            ExecutionStatus.COMPLETED,
            ExecutionStatus.FAILED,
            ExecutionStatus.CANCELLED,
        ):
            return execution
        if (
            execution.status == ExecutionStatus.WAITING
            and execution.context.get("paused_reason") == "needs_information"
        ):
            return execution  # a resubmission starts a fresh execution

        execution.status = ExecutionStatus.RUNNING
        execution.started_at = execution.started_at or utcnow()
        if request.status == RequestStatus.SUBMITTED:
            transition(request, RequestStatus.PROCESSING)
        await self.session.commit()

        steps = sorted(execution.steps, key=lambda s: s.index)
        for step in steps:
            if step.index < execution.current_step_index or step.status in (
                StepStatus.COMPLETED,
                StepStatus.SKIPPED,
            ):
                continue
            step.status = StepStatus.RUNNING
            step.started_at = step.started_at or utcnow()
            await self.session.commit()

            ctx = StepContext(
                session=self.session,
                settings=self.settings,
                execution=execution,
                step=step,
                request=request,
                config=(step.input_ref or {}).get("config") or {},
                engine=self,
            )
            try:
                result = await HANDLERS[step.step_type](ctx)
            except Exception as exc:
                await self._fail(execution, request, step, exc)
                retryable = bool(getattr(exc, "retryable", False))
                raise WorkflowStepError(
                    f"Step '{step.name}' failed: {exc}", retryable=retryable
                ) from exc

            if result.status == "waiting":
                step.status = StepStatus.WAITING
                step.output_ref = result.output or None
                execution.current_step_index = step.index
                execution.status = ExecutionStatus.WAITING
                await self.audit.record(
                    event_type=AuditEvent.WORKFLOW_WAITING,
                    entity_type=AuditEntity.WORKFLOW_EXECUTION,
                    entity_id=execution.id,
                    organization_id=execution.organization_id,
                    details={
                        "step": step.name,
                        "request_id": str(request.id),
                        "reason": result.output.get("reason"),
                    },
                )
                await self.session.commit()
                return execution

            step.status = StepStatus.COMPLETED
            step.completed_at = utcnow()
            step.output_ref = result.output or None
            step.error = None
            execution.current_step_index = step.index + 1
            await self.audit.record(
                event_type=AuditEvent.WORKFLOW_STEP_COMPLETED,
                entity_type=AuditEntity.WORKFLOW_EXECUTION,
                entity_id=execution.id,
                organization_id=execution.organization_id,
                details={"step": step.name, "index": step.index, "request_id": str(request.id)},
            )
            if result.status == "stop":
                for remaining in steps:
                    if remaining.index > step.index and remaining.status == StepStatus.PENDING:
                        remaining.status = StepStatus.SKIPPED
                await self._complete(execution, request, outcome=result.outcome or "stopped")
                return execution
            await self.session.commit()

        await self._complete(execution, request, outcome="completed")
        return execution

    async def _complete(
        self, execution: WorkflowExecution, request: OperationRequest, *, outcome: str
    ) -> None:
        execution.status = ExecutionStatus.COMPLETED
        execution.outcome = outcome
        execution.finished_at = utcnow()
        await self.audit.record(
            event_type=AuditEvent.WORKFLOW_COMPLETED,
            entity_type=AuditEntity.WORKFLOW_EXECUTION,
            entity_id=execution.id,
            organization_id=execution.organization_id,
            details={"request_id": str(request.id), "outcome": outcome},
        )
        await self.session.commit()

    async def _fail(
        self,
        execution: WorkflowExecution,
        request: OperationRequest,
        step: WorkflowStep,
        exc: Exception,
    ) -> None:
        from app.modules.integrations.webhooks import emit_event
        from app.modules.notifications.service import NotificationService

        code = getattr(exc, "code", None) or exc.__class__.__name__
        message = f"{code}: {exc}"[:2000]
        logger.exception("Workflow step %s failed for execution %s", step.name, execution.id)
        step.status = StepStatus.FAILED
        step.error = message
        execution.status = ExecutionStatus.FAILED
        execution.error = message
        execution.current_step_index = step.index
        context = dict(execution.context)
        context["status_before_failure"] = request.status.value
        execution.context = context
        if request.status not in (RequestStatus.FAILED, RequestStatus.CANCELLED):
            transition(request, RequestStatus.FAILED)
        request.failure_reason = message
        await self.audit.record(
            event_type=AuditEvent.WORKFLOW_STEP_FAILED,
            entity_type=AuditEntity.WORKFLOW_EXECUTION,
            entity_id=execution.id,
            organization_id=execution.organization_id,
            details={
                "step": step.name,
                "index": step.index,
                "error": message[:500],
                "retry_count": step.retry_count,
            },
        )
        await self.audit.record(
            event_type=AuditEvent.REQUEST_FAILED,
            entity_type=AuditEntity.REQUEST,
            entity_id=request.id,
            organization_id=request.organization_id,
            details={"reference": request.reference, "step": step.name, "error": message[:500]},
        )
        await NotificationService(self.session, settings=self.settings).request_failed(
            request, message, attempt=step.retry_count
        )
        await emit_event(
            self.session,
            request.organization_id,
            "request.failed",
            {
                "request_id": str(request.id),
                "reference": request.reference,
                "step": step.name,
                "error": message[:500],
            },
            dedupe=f"request.failed:{request.id}:{execution.id}:{step.retry_count}",
        )
        await self.session.commit()

    async def retry(
        self, execution_id: uuid.UUID, *, actor_user_id: uuid.UUID | None
    ) -> WorkflowExecution:
        execution, request, _ = await self._load(execution_id)
        if execution.status != ExecutionStatus.FAILED:
            raise InvalidStateError(
                "Only failed executions can be retried", code="execution_not_failed"
            )
        failed = next((s for s in execution.steps if s.status == StepStatus.FAILED), None)
        if failed is None:
            raise InvalidStateError("No failed step to retry", code="no_failed_step")
        failed.status = StepStatus.PENDING
        failed.retry_count += 1
        failed.error = None
        failed.completed_at = None
        execution.status = ExecutionStatus.RUNNING
        execution.retry_count += 1
        execution.error = None
        execution.current_step_index = failed.index
        previous = execution.context.get("status_before_failure")
        if request.status == RequestStatus.FAILED:
            target = RequestStatus(previous) if previous else RequestStatus.PROCESSING
            if target in (RequestStatus.SUBMITTED, RequestStatus.FAILED):
                target = RequestStatus.PROCESSING
            transition(request, target)
        request.failure_reason = None
        await self.audit.record(
            event_type=AuditEvent.WORKFLOW_RETRIED,
            entity_type=AuditEntity.WORKFLOW_EXECUTION,
            entity_id=execution.id,
            organization_id=execution.organization_id,
            actor_user_id=actor_user_id,
            details={
                "step": failed.name,
                "retry_count": failed.retry_count,
                "request_id": str(request.id),
            },
        )
        await self.session.commit()
        await dispatch_execution(self.session, execution.id)
        return execution

    async def pause_for_information(self, request: OperationRequest) -> None:
        """A human asked the submitter for more information: park the active execution."""
        executions = await self._active(request.id)
        for execution in executions:
            execution.status = ExecutionStatus.WAITING
            context = dict(execution.context)
            context["paused_reason"] = "needs_information"
            execution.context = context
            for step in execution.steps:
                if step.status == StepStatus.RUNNING:
                    step.status = StepStatus.WAITING
            await self.audit.record(
                event_type=AuditEvent.WORKFLOW_WAITING,
                entity_type=AuditEntity.WORKFLOW_EXECUTION,
                entity_id=execution.id,
                organization_id=execution.organization_id,
                details={"request_id": str(request.id), "reason": "needs_information"},
            )
        await self.session.flush()

    async def cancel_for_request(
        self, request: OperationRequest, *, reason: str, actor_user_id: uuid.UUID | None
    ) -> int:
        return await self._cancel_active(request, reason=reason, actor_user_id=actor_user_id)

    async def _active(self, request_id: uuid.UUID) -> list[WorkflowExecution]:
        return list(
            (
                await self.session.execute(
                    select(WorkflowExecution)
                    .options(selectinload(WorkflowExecution.steps))
                    .where(
                        WorkflowExecution.request_id == request_id,
                        WorkflowExecution.status.in_(ACTIVE_EXECUTION_STATUSES),
                    )
                )
            )
            .scalars()
            .all()
        )

    async def _cancel_active(
        self, request: OperationRequest, *, reason: str, actor_user_id: uuid.UUID | None
    ) -> int:
        executions = await self._active(request.id)
        for execution in executions:
            execution.status = ExecutionStatus.CANCELLED
            execution.outcome = "cancelled"
            execution.error = reason
            execution.finished_at = utcnow()
            for step in execution.steps:
                if step.status in (StepStatus.PENDING, StepStatus.RUNNING, StepStatus.WAITING):
                    step.status = StepStatus.SKIPPED
            await self.audit.record(
                event_type=AuditEvent.WORKFLOW_CANCELLED,
                entity_type=AuditEntity.WORKFLOW_EXECUTION,
                entity_id=execution.id,
                organization_id=execution.organization_id,
                actor_user_id=actor_user_id,
                details={"request_id": str(request.id), "reason": reason},
            )
        await self.session.flush()
        return len(executions)

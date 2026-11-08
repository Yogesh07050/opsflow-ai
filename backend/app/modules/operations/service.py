"""Operation requests: lifecycle commands, queries and the merged timeline."""

from __future__ import annotations

import builtins
import uuid
from datetime import datetime, time
from typing import Any

from pydantic import ValidationError
from sqlalchemy import func, or_, select, update
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.api.deps import OrgContext
from app.core.config import Settings, get_settings
from app.core.exceptions import (
    InvalidStateError,
    NotFoundError,
    PermissionDeniedError,
    ValidationFailedError,
)
from app.core.pagination import PageParams, paginate_statement
from app.core.permissions import Permission
from app.core.schemas import UserBrief
from app.core.time import utcnow
from app.modules.approvals.models import ApprovalHistory
from app.modules.audit.events import AuditEntity, AuditEvent
from app.modules.audit.models import AuditLog
from app.modules.audit.service import AuditService
from app.modules.documents.models import Document
from app.modules.documents.service import DocumentService
from app.modules.operations.models import (
    CANCELLABLE_STATUSES,
    EDITABLE_STATUSES,
    REFERENCE_PREFIX,
    OperationRequest,
    RequestStatus,
    RequestType,
)
from app.modules.operations.policies import OrganizationPolicies, load_policies
from app.modules.operations.schemas import (
    CancelRequestPayload,
    InformationRequestPayload,
    RequestCreate,
    RequestFilters,
    RequestUpdate,
    ResubmitRequest,
    TimelineEntry,
    denormalized_fields,
    validate_request_data,
)
from app.modules.operations.transitions import transition
from app.modules.organizations.models import Organization
from app.modules.workflows.models import WorkflowExecution, WorkflowStep


def _data_or_422(request_type: RequestType, data: dict[str, Any]) -> dict[str, Any]:
    try:
        return validate_request_data(request_type, data)
    except ValidationError as exc:
        raise ValidationFailedError(
            "The request data is invalid for this request type",
            code="invalid_request_data",
            details=[
                {"loc": ["data", *[str(p) for p in e["loc"]]], "msg": e["msg"], "type": e["type"]}
                for e in exc.errors()
            ],
        ) from exc


class OperationService:
    def __init__(self, session: AsyncSession, *, settings: Settings | None = None) -> None:
        self.session = session
        self.settings = settings or get_settings()
        self.audit = AuditService(session)
        self.documents = DocumentService(session, settings=self.settings)

    # ── Helpers ──────────────────────────────────────────────────────────────
    async def policies(self, organization_id: uuid.UUID) -> OrganizationPolicies:
        stored = (
            await self.session.execute(
                select(Organization.policies).where(Organization.id == organization_id)
            )
        ).scalar_one()
        return load_policies(stored)

    async def _next_reference(
        self, organization_id: uuid.UUID, request_type: RequestType
    ) -> tuple[int, str]:
        number = (
            await self.session.execute(
                update(Organization)
                .where(Organization.id == organization_id)
                .values(request_counter=Organization.request_counter + 1)
                .returning(Organization.request_counter)
            )
        ).scalar_one()
        return number, f"{REFERENCE_PREFIX[request_type]}-{number:04d}"

    def _can_act(self, ctx: OrgContext, request: OperationRequest) -> bool:
        return request.submitted_by_user_id == ctx.user.id or ctx.has(Permission.REQUESTS_MANAGE)

    def allowed_actions(self, ctx: OrgContext, request: OperationRequest) -> list[str]:
        actions: list[str] = []
        is_owner = request.submitted_by_user_id == ctx.user.id
        manage = ctx.has(Permission.REQUESTS_MANAGE)
        if request.status in EDITABLE_STATUSES and (is_owner or manage):
            actions.append("edit")
        if request.status == RequestStatus.DRAFT and (is_owner or manage):
            actions.append("submit")
        if request.status == RequestStatus.NEEDS_INFORMATION and (is_owner or manage):
            actions.append("resubmit")
        if request.status in CANCELLABLE_STATUSES and (is_owner or manage):
            actions.append("cancel")
        if (
            request.status == RequestStatus.PENDING_APPROVAL
            and not is_owner
            and (ctx.has(Permission.APPROVALS_DECIDE) or manage)
        ):
            actions.append("request_information")
        if request.status == RequestStatus.FAILED and manage:
            actions.append("retry")
        return actions

    # ── Queries ──────────────────────────────────────────────────────────────
    async def get(
        self, ctx: OrgContext, request_id: uuid.UUID, *, for_update: bool = False
    ) -> OperationRequest:
        stmt = (
            select(OperationRequest)
            .options(selectinload(OperationRequest.submitted_by))
            .where(
                OperationRequest.id == request_id,
                OperationRequest.organization_id == ctx.organization_id,
            )
        )
        if for_update:
            stmt = stmt.with_for_update(of=OperationRequest)
        request = (await self.session.execute(stmt)).scalar_one_or_none()
        if request is None:
            raise NotFoundError("Request not found", code="request_not_found")
        if request.submitted_by_user_id != ctx.user.id and not ctx.has(
            Permission.REQUESTS_VIEW_ALL
        ):
            raise NotFoundError("Request not found", code="request_not_found")
        return request

    async def list(
        self, ctx: OrgContext, filters: RequestFilters, params: PageParams
    ) -> tuple[list[OperationRequest], int]:
        stmt = (
            select(OperationRequest)
            .options(selectinload(OperationRequest.submitted_by))
            .where(OperationRequest.organization_id == ctx.organization_id)
            .order_by(OperationRequest.created_at.desc())
        )
        if filters.mine or not ctx.has(Permission.REQUESTS_VIEW_ALL):
            stmt = stmt.where(OperationRequest.submitted_by_user_id == ctx.user.id)
        if filters.request_type:
            stmt = stmt.where(OperationRequest.request_type == filters.request_type)
        if filters.status:
            stmt = stmt.where(OperationRequest.status == filters.status)
        if filters.priority:
            stmt = stmt.where(OperationRequest.priority == filters.priority)
        if filters.created_from:
            stmt = stmt.where(
                OperationRequest.created_at >= datetime.combine(filters.created_from, time.min)
            )
        if filters.created_to:
            stmt = stmt.where(
                OperationRequest.created_at <= datetime.combine(filters.created_to, time.max)
            )
        if filters.search:
            pattern = f"%{filters.search.strip().lower()}%"
            stmt = stmt.where(
                or_(
                    func.lower(OperationRequest.reference).like(pattern),
                    func.lower(OperationRequest.title).like(pattern),
                    func.lower(OperationRequest.description).like(pattern),
                    func.lower(OperationRequest.category).like(pattern),
                )
            )
        return await paginate_statement(self.session, stmt, params)

    # ── Commands ─────────────────────────────────────────────────────────────
    async def create(self, ctx: OrgContext, payload: RequestCreate) -> OperationRequest:
        data = _data_or_422(payload.request_type, payload.data)
        number, reference = await self._next_reference(ctx.organization_id, payload.request_type)
        request = OperationRequest(
            organization_id=ctx.organization_id,
            request_number=number,
            reference=reference,
            request_type=payload.request_type,
            status=RequestStatus.DRAFT,
            priority=payload.priority,
            title=payload.title,
            description=payload.description,
            submitted_by_user_id=ctx.user.id,
            data=data,
            **denormalized_fields(payload.request_type, data),
        )
        self.session.add(request)
        await self.session.flush()
        await self.documents.attach_to_request(ctx, request, payload.document_ids)
        await self.audit.record(
            event_type=AuditEvent.REQUEST_CREATED,
            entity_type=AuditEntity.REQUEST,
            entity_id=request.id,
            organization_id=ctx.organization_id,
            actor_user_id=ctx.user.id,
            details={
                "reference": reference,
                "request_type": payload.request_type.value,
                "title": payload.title,
            },
        )
        await self.session.commit()
        if payload.submit:
            return await self.submit(ctx, request.id)
        return await self.get(ctx, request.id)

    async def update(
        self, ctx: OrgContext, request_id: uuid.UUID, payload: RequestUpdate
    ) -> OperationRequest:
        request = await self.get(ctx, request_id, for_update=True)
        if not self._can_act(ctx, request):
            raise PermissionDeniedError("You cannot edit this request")
        if request.status not in EDITABLE_STATUSES:
            raise InvalidStateError(
                f"A request in status {request.status.value} cannot be edited",
                code="request_not_editable",
            )
        changes: dict[str, Any] = {}
        if payload.title is not None and payload.title != request.title:
            changes["title"] = payload.title
            request.title = payload.title
        if payload.description is not None and payload.description != request.description:
            changes["description"] = True
            request.description = payload.description
        if payload.priority is not None and payload.priority != request.priority:
            changes["priority"] = payload.priority.value
            request.priority = payload.priority
        if payload.data is not None:
            data = _data_or_422(request.request_type, payload.data)
            request.data = data
            for key, value in denormalized_fields(request.request_type, data).items():
                setattr(request, key, value)
            changes["data"] = sorted(data.keys())
        if payload.document_ids is not None:
            await self.documents.attach_to_request(ctx, request, payload.document_ids)
            changes["documents"] = len(payload.document_ids)
        if changes:
            await self.audit.record(
                event_type=AuditEvent.REQUEST_UPDATED,
                entity_type=AuditEntity.REQUEST,
                entity_id=request.id,
                organization_id=ctx.organization_id,
                actor_user_id=ctx.user.id,
                details=changes,
            )
        await self.session.commit()
        return await self.get(ctx, request.id)

    async def submit(self, ctx: OrgContext, request_id: uuid.UUID) -> OperationRequest:
        from app.modules.integrations.webhooks import emit_event
        from app.modules.workflows.engine import WorkflowEngine

        request = await self.get(ctx, request_id, for_update=True)
        if not self._can_act(ctx, request):
            raise PermissionDeniedError("You cannot submit this request")
        _data_or_422(
            request.request_type, request.data
        )  # a draft may have been created with partial data
        resubmission = request.status == RequestStatus.NEEDS_INFORMATION
        transition(request, RequestStatus.SUBMITTED)
        if resubmission:
            request.resubmission_count += 1
            request.information_request = None
            request.information_requested_by_user_id = None
            request.information_requested_at = None
        await self.audit.record(
            event_type=AuditEvent.REQUEST_RESUBMITTED
            if resubmission
            else AuditEvent.REQUEST_SUBMITTED,
            entity_type=AuditEntity.REQUEST,
            entity_id=request.id,
            organization_id=ctx.organization_id,
            actor_user_id=ctx.user.id,
            details={
                "reference": request.reference,
                "resubmission_count": request.resubmission_count,
            },
        )
        await emit_event(
            self.session,
            ctx.organization_id,
            "request.submitted",
            {
                "request_id": str(request.id),
                "reference": request.reference,
                "request_type": request.request_type.value,
                "title": request.title,
                "amount": str(request.amount) if request.amount is not None else None,
                "currency": request.currency,
                "resubmission": resubmission,
            },
        )
        await self.session.commit()
        await WorkflowEngine(self.session, settings=self.settings).start(
            request, actor_user_id=ctx.user.id
        )
        return await self.get(ctx, request.id)

    async def resubmit(
        self, ctx: OrgContext, request_id: uuid.UUID, payload: ResubmitRequest
    ) -> OperationRequest:
        request = await self.get(ctx, request_id)
        if request.status != RequestStatus.NEEDS_INFORMATION:
            raise InvalidStateError(
                "Only requests awaiting information can be resubmitted",
                code="not_awaiting_information",
            )
        await self.update(
            ctx,
            request_id,
            RequestUpdate(**payload.model_dump(exclude={"message"}, exclude_none=True)),
        )
        if payload.message:
            await self.audit.record(
                event_type=AuditEvent.REQUEST_UPDATED,
                entity_type=AuditEntity.REQUEST,
                entity_id=request.id,
                organization_id=ctx.organization_id,
                actor_user_id=ctx.user.id,
                details={"response_to_information_request": payload.message[:2000]},
            )
        return await self.submit(ctx, request_id)

    async def cancel(
        self, ctx: OrgContext, request_id: uuid.UUID, payload: CancelRequestPayload
    ) -> OperationRequest:
        from app.modules.approvals.service import ApprovalService
        from app.modules.integrations.webhooks import emit_event
        from app.modules.workflows.engine import WorkflowEngine

        request = await self.get(ctx, request_id, for_update=True)
        if not self._can_act(ctx, request):
            raise PermissionDeniedError("You cannot cancel this request")
        if request.status not in CANCELLABLE_STATUSES:
            raise InvalidStateError(
                f"A request in status {request.status.value} cannot be cancelled",
                code="request_not_cancellable",
            )
        transition(request, RequestStatus.CANCELLED)
        await ApprovalService(self.session, settings=self.settings).cancel_pending(
            request, actor_user_id=ctx.user.id, reason=payload.reason or "Request cancelled"
        )
        await WorkflowEngine(self.session, settings=self.settings).cancel_for_request(
            request, reason="request cancelled", actor_user_id=ctx.user.id
        )
        await self.audit.record(
            event_type=AuditEvent.REQUEST_CANCELLED,
            entity_type=AuditEntity.REQUEST,
            entity_id=request.id,
            organization_id=ctx.organization_id,
            actor_user_id=ctx.user.id,
            details={"reference": request.reference, "reason": payload.reason},
        )
        await emit_event(
            self.session,
            ctx.organization_id,
            "request.cancelled",
            {
                "request_id": str(request.id),
                "reference": request.reference,
                "reason": payload.reason,
            },
        )
        await self.session.commit()
        return await self.get(ctx, request.id)

    async def request_information(
        self, ctx: OrgContext, request_id: uuid.UUID, payload: InformationRequestPayload
    ) -> OperationRequest:
        """An approver/manager sends the request back to the submitter with a question."""
        from app.modules.approvals.service import ApprovalService
        from app.modules.integrations.webhooks import emit_event
        from app.modules.notifications.service import NotificationService
        from app.modules.workflows.engine import WorkflowEngine

        request = await self.get(ctx, request_id, for_update=True)
        if not (ctx.has(Permission.APPROVALS_DECIDE) or ctx.has(Permission.REQUESTS_MANAGE)):
            raise PermissionDeniedError("You cannot request information on this request")
        if request.submitted_by_user_id == ctx.user.id:
            raise PermissionDeniedError(
                "You cannot request information on your own request", code="own_request"
            )
        if request.status != RequestStatus.PENDING_APPROVAL:
            raise InvalidStateError(
                "Information can only be requested while a request awaits approval",
                code="not_pending_approval",
            )
        transition(request, RequestStatus.NEEDS_INFORMATION)
        request.information_request = payload.message
        request.information_requested_by_user_id = ctx.user.id
        request.information_requested_at = utcnow()
        await ApprovalService(self.session, settings=self.settings).mark_info_requested(
            request, actor_user_id=ctx.user.id, message=payload.message
        )
        await WorkflowEngine(self.session, settings=self.settings).pause_for_information(request)
        await self.audit.record(
            event_type=AuditEvent.REQUEST_INFORMATION_REQUESTED,
            entity_type=AuditEntity.REQUEST,
            entity_id=request.id,
            organization_id=ctx.organization_id,
            actor_user_id=ctx.user.id,
            details={"reference": request.reference, "message": payload.message[:500]},
        )
        await NotificationService(self.session, settings=self.settings).information_requested(
            request, requested_by=ctx.user, message=payload.message
        )
        await emit_event(
            self.session,
            ctx.organization_id,
            "request.needs_information",
            {
                "request_id": str(request.id),
                "reference": request.reference,
                "message": payload.message,
            },
        )
        await self.session.commit()
        return await self.get(ctx, request.id)

    # ── Timeline ─────────────────────────────────────────────────────────────
    async def timeline(
        self, ctx: OrgContext, request_id: uuid.UUID
    ) -> builtins.list[TimelineEntry]:
        request = await self.get(ctx, request_id)
        entries: list[TimelineEntry] = []

        document_ids = select(Document.id).where(Document.request_id == request.id)
        logs = (
            (
                await self.session.execute(
                    select(AuditLog)
                    .options(selectinload(AuditLog.actor))
                    .where(
                        AuditLog.organization_id == ctx.organization_id,
                        or_(
                            AuditLog.entity_id == request.id,
                            AuditLog.entity_id.in_(document_ids),
                            AuditLog.details["request_id"].astext == str(request.id),
                        ),
                    )
                    .order_by(AuditLog.created_at.asc())
                )
            )
            .scalars()
            .all()
        )
        for log in logs:
            entries.append(
                TimelineEntry(
                    at=log.created_at,
                    kind="document" if log.entity_type == AuditEntity.DOCUMENT.value else "audit",
                    title=log.event_type.split(".")[-1].replace("_", " ").capitalize(),
                    detail=log.event_type,
                    actor=UserBrief.model_validate(log.actor) if log.actor else None,
                    data=log.details or None,
                )
            )

        steps = (
            (
                await self.session.execute(
                    select(WorkflowStep)
                    .join(WorkflowExecution, WorkflowExecution.id == WorkflowStep.execution_id)
                    .where(
                        WorkflowExecution.request_id == request.id,
                        WorkflowStep.started_at.is_not(None),
                    )
                    .order_by(WorkflowStep.started_at.asc())
                )
            )
            .scalars()
            .all()
        )
        for step in steps:
            entries.append(
                TimelineEntry(
                    at=step.completed_at or step.started_at or step.created_at,
                    kind="step",
                    title=f"Workflow step: {step.name.replace('_', ' ')}",
                    detail=step.error,
                    status=step.status.value,
                    data={
                        "execution_id": str(step.execution_id),
                        "index": step.index,
                        "output": step.output_ref,
                    },
                )
            )

        history = (
            (
                await self.session.execute(
                    select(ApprovalHistory)
                    .options(selectinload(ApprovalHistory.actor))
                    .where(ApprovalHistory.request_id == request.id)
                    .order_by(ApprovalHistory.created_at.asc())
                )
            )
            .scalars()
            .all()
        )
        for item in history:
            entries.append(
                TimelineEntry(
                    at=item.created_at,
                    kind="approval",
                    title=f"Approval {item.action.value.lower().replace('_', ' ')}",
                    detail=item.comment,
                    actor=UserBrief.model_validate(item.actor) if item.actor else None,
                    status=item.action.value,
                    data=item.details,
                )
            )

        entries.sort(key=lambda e: e.at)
        return entries

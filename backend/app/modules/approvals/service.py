"""Human approvals: creation per policy tier, authorization, atomic decisions, history."""

from __future__ import annotations

import builtins
import uuid
from datetime import timedelta
from typing import Any, cast

from sqlalchemy import Select, func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.api.deps import OrgContext
from app.core.config import Settings, get_settings
from app.core.exceptions import InvalidStateError, NotFoundError, PermissionDeniedError
from app.core.pagination import PageParams, paginate_statement
from app.core.permissions import ROLE_RANK, Permission, Role
from app.core.time import utcnow
from app.modules.approvals.models import (
    ApprovalAction,
    ApprovalHistory,
    ApprovalRequest,
    ApprovalStatus,
)
from app.modules.audit.events import AuditEntity, AuditEvent
from app.modules.audit.service import AuditService
from app.modules.auth.models import User
from app.modules.operations.models import OperationRequest, RequestStatus
from app.modules.operations.transitions import transition
from app.modules.organizations.models import MemberStatus, OrganizationMember

APPROVAL_DUE_DAYS = 3


class ApprovalService:
    def __init__(self, session: AsyncSession, *, settings: Settings | None = None) -> None:
        self.session = session
        self.settings = settings or get_settings()
        self.audit = AuditService(session)

    # ── Assignment ───────────────────────────────────────────────────────────
    async def eligible_user_ids(
        self, organization_id: uuid.UUID, role: Role, exclude: uuid.UUID
    ) -> list[uuid.UUID]:
        roles = [r for r in Role if ROLE_RANK[r] >= ROLE_RANK[role]]
        rows = (
            (
                await self.session.execute(
                    select(OrganizationMember.user_id).where(
                        OrganizationMember.organization_id == organization_id,
                        OrganizationMember.status == MemberStatus.ACTIVE,
                        OrganizationMember.role.in_(roles),
                        OrganizationMember.user_id != exclude,
                    )
                )
            )
            .scalars()
            .all()
        )
        return list(rows)

    async def pick_approver(
        self, organization_id: uuid.UUID, role: Role, exclude: uuid.UUID
    ) -> uuid.UUID | None:
        """Prefer members holding exactly the required role, then higher roles; balance by open workload."""
        for candidate_roles in ([role], [r for r in Role if ROLE_RANK[r] > ROLE_RANK[role]]):
            pending = (
                select(ApprovalRequest.assigned_to_user_id, func.count().label("open"))
                .where(
                    ApprovalRequest.organization_id == organization_id,
                    ApprovalRequest.status == ApprovalStatus.PENDING,
                )
                .group_by(ApprovalRequest.assigned_to_user_id)
                .subquery()
            )
            rows = (
                await self.session.execute(
                    select(OrganizationMember.user_id, func.coalesce(pending.c.open, 0))
                    .outerjoin(pending, pending.c.assigned_to_user_id == OrganizationMember.user_id)
                    .where(
                        OrganizationMember.organization_id == organization_id,
                        OrganizationMember.status == MemberStatus.ACTIVE,
                        OrganizationMember.role.in_(candidate_roles),
                        OrganizationMember.user_id != exclude,
                    )
                    .order_by(
                        func.coalesce(pending.c.open, 0).asc(), OrganizationMember.joined_at.asc()
                    )
                    .limit(1)
                )
            ).first()
            if rows:
                return cast(uuid.UUID, rows[0])
        return None

    # ── Creation (called by the workflow engine) ─────────────────────────────
    async def create_tier(
        self,
        request: OperationRequest,
        *,
        execution_id: uuid.UUID,
        sequence: int,
        role: Role,
        policy_rule: dict[str, Any] | None,
    ) -> ApprovalRequest:
        from app.modules.integrations.webhooks import emit_event
        from app.modules.notifications.service import NotificationService

        assignee = await self.pick_approver(
            request.organization_id, role, exclude=request.submitted_by_user_id
        )
        approval = ApprovalRequest(
            organization_id=request.organization_id,
            request_id=request.id,
            execution_id=execution_id,
            sequence=sequence,
            required_role=role,
            assigned_to_user_id=assignee,
            status=ApprovalStatus.PENDING,
            policy_rule=policy_rule,
            due_at=utcnow() + timedelta(days=APPROVAL_DUE_DAYS),
        )
        self.session.add(approval)
        await self.session.flush()
        self.session.add(
            ApprovalHistory(
                organization_id=request.organization_id,
                approval_request_id=approval.id,
                request_id=request.id,
                actor_user_id=None,
                action=ApprovalAction.CREATED,
                details={
                    "sequence": sequence,
                    "required_role": role.value,
                    "assigned_to": str(assignee) if assignee else None,
                },
                channel="workflow",
            )
        )
        await self.audit.record(
            event_type=AuditEvent.APPROVAL_REQUESTED,
            entity_type=AuditEntity.APPROVAL,
            entity_id=approval.id,
            organization_id=request.organization_id,
            details={
                "request_id": str(request.id),
                "reference": request.reference,
                "sequence": sequence,
                "required_role": role.value,
                "assigned_to": str(assignee) if assignee else None,
            },
        )
        recipients = (
            [assignee]
            if assignee
            else await self.eligible_user_ids(
                request.organization_id, role, exclude=request.submitted_by_user_id
            )
        )
        await NotificationService(self.session, settings=self.settings).approval_requested(
            request, approval, recipients
        )
        await emit_event(
            self.session,
            request.organization_id,
            "approval.requested",
            {
                "approval_id": str(approval.id),
                "request_id": str(request.id),
                "reference": request.reference,
                "required_role": role.value,
                "sequence": sequence,
            },
        )
        await self.session.flush()
        return approval

    # ── Queries ──────────────────────────────────────────────────────────────
    def _base_query(self) -> Select[tuple[ApprovalRequest]]:
        return select(ApprovalRequest).options(
            selectinload(ApprovalRequest.request).selectinload(OperationRequest.submitted_by),
            selectinload(ApprovalRequest.assigned_to),
            selectinload(ApprovalRequest.decided_by),
            selectinload(ApprovalRequest.history).selectinload(ApprovalHistory.actor),
        )

    def can_decide(self, ctx: OrgContext, approval: ApprovalRequest) -> bool:
        if approval.status != ApprovalStatus.PENDING or not ctx.has(Permission.APPROVALS_DECIDE):
            return False
        if approval.request.submitted_by_user_id == ctx.user.id:
            return False
        if approval.assigned_to_user_id == ctx.user.id:
            return True
        if ctx.role in (Role.OWNER, Role.ADMIN):
            return True  # explicit override for organisation administrators
        return (
            approval.assigned_to_user_id is None
            and ROLE_RANK[ctx.role] >= ROLE_RANK[approval.required_role]
        )

    def _visibility(self, ctx: OrgContext):  # type: ignore[no-untyped-def]
        base = ApprovalRequest.organization_id == ctx.organization_id
        if ctx.has(Permission.APPROVALS_VIEW_ALL):
            return base
        own_request = ApprovalRequest.request_id.in_(
            select(OperationRequest.id).where(OperationRequest.submitted_by_user_id == ctx.user.id)
        )
        if not ctx.has(Permission.APPROVALS_DECIDE):
            return base & own_request
        eligible_roles = [r.value for r in Role if ROLE_RANK[ctx.role] >= ROLE_RANK[r]]
        return base & or_(
            ApprovalRequest.assigned_to_user_id == ctx.user.id,
            (ApprovalRequest.assigned_to_user_id.is_(None))
            & ApprovalRequest.required_role.in_(eligible_roles),
            ApprovalRequest.decided_by_user_id == ctx.user.id,
            own_request,
        )

    async def list(
        self,
        ctx: OrgContext,
        params: PageParams,
        *,
        status: ApprovalStatus | None = None,
        mine: bool = False,
        request_id: uuid.UUID | None = None,
    ) -> tuple[list[ApprovalRequest], int]:
        stmt = (
            self._base_query()
            .where(self._visibility(ctx))
            .order_by(ApprovalRequest.created_at.desc())
        )
        if status:
            stmt = stmt.where(ApprovalRequest.status == status)
        if mine:
            stmt = stmt.where(ApprovalRequest.assigned_to_user_id == ctx.user.id)
        if request_id:
            stmt = stmt.where(ApprovalRequest.request_id == request_id)
        return await paginate_statement(self.session, stmt, params)

    async def get(self, ctx: OrgContext, approval_id: uuid.UUID) -> ApprovalRequest:
        approval = (
            await self.session.execute(
                self._base_query()
                .where(ApprovalRequest.id == approval_id, self._visibility(ctx))
                .execution_options(populate_existing=True)  # always reflect the stored state
            )
        ).scalar_one_or_none()
        if approval is None:
            raise NotFoundError("Approval not found", code="approval_not_found")
        return approval

    async def pending_count(self, ctx: OrgContext) -> int:
        stmt = (
            select(func.count())
            .select_from(ApprovalRequest)
            .where(self._visibility(ctx), ApprovalRequest.status == ApprovalStatus.PENDING)
        )
        if not ctx.has(Permission.APPROVALS_DECIDE):
            return 0
        return int((await self.session.execute(stmt)).scalar_one())

    # ── Decisions ────────────────────────────────────────────────────────────
    async def _lock(
        self, ctx: OrgContext, approval_id: uuid.UUID
    ) -> tuple[ApprovalRequest, OperationRequest]:
        approval = (
            await self.session.execute(
                select(ApprovalRequest)
                .where(
                    ApprovalRequest.id == approval_id,
                    ApprovalRequest.organization_id == ctx.organization_id,
                )
                .with_for_update()
            )
        ).scalar_one_or_none()
        if approval is None:
            raise NotFoundError("Approval not found", code="approval_not_found")
        request = (
            await self.session.execute(
                select(OperationRequest)
                .options(selectinload(OperationRequest.submitted_by))
                .where(OperationRequest.id == approval.request_id)
                .with_for_update(of=OperationRequest)
            )
        ).scalar_one()
        approval.request = request
        if approval.status != ApprovalStatus.PENDING:
            raise InvalidStateError(
                f"This approval was already {approval.status.value.lower().replace('_', ' ')}",
                code="approval_resolved",
            )
        if request.submitted_by_user_id == ctx.user.id:
            raise PermissionDeniedError("You cannot decide on your own request", code="own_request")
        if not self.can_decide(ctx, approval):
            raise PermissionDeniedError("This approval is not assigned to you", code="not_assigned")
        return approval, request

    async def _history(
        self,
        approval: ApprovalRequest,
        ctx: OrgContext,
        action: ApprovalAction,
        comment: str | None,
        details: dict[str, Any] | None = None,
    ) -> None:
        entry = ApprovalHistory(
            organization_id=approval.organization_id,
            approval_request_id=approval.id,
            request_id=approval.request_id,
            actor_user_id=ctx.user.id,
            action=action,
            comment=comment,
            details=details,
        )
        entry.actor = ctx.user
        self.session.add(entry)
        if "history" in approval.__dict__:  # keep an already-loaded collection in sync
            approval.history.append(entry)

    async def approve(
        self, ctx: OrgContext, approval_id: uuid.UUID, comment: str | None
    ) -> ApprovalRequest:
        from app.modules.integrations.webhooks import emit_event
        from app.workers.dispatch import dispatch_execution

        approval, request = await self._lock(ctx, approval_id)
        approval.status = ApprovalStatus.APPROVED
        approval.decided_by_user_id = ctx.user.id
        approval.decided_by = ctx.user
        approval.decided_at = utcnow()
        approval.decision_reason = comment
        await self._history(
            approval, ctx, ApprovalAction.APPROVED, comment, {"sequence": approval.sequence}
        )
        await self.audit.record(
            event_type=AuditEvent.APPROVAL_GRANTED,
            entity_type=AuditEntity.APPROVAL,
            entity_id=approval.id,
            organization_id=ctx.organization_id,
            actor_user_id=ctx.user.id,
            details={
                "request_id": str(request.id),
                "reference": request.reference,
                "sequence": approval.sequence,
                "comment": comment,
            },
        )
        await emit_event(
            self.session,
            ctx.organization_id,
            "approval.decided",
            {
                "approval_id": str(approval.id),
                "request_id": str(request.id),
                "reference": request.reference,
                "decision": "approved",
                "sequence": approval.sequence,
            },
        )
        await self.session.commit()
        if request.current_execution_id:
            await dispatch_execution(self.session, request.current_execution_id)
        return await self.get(ctx, approval_id)

    async def reject(self, ctx: OrgContext, approval_id: uuid.UUID, reason: str) -> ApprovalRequest:
        from app.modules.integrations.webhooks import emit_event
        from app.modules.notifications.service import NotificationService
        from app.workers.dispatch import dispatch_execution

        approval, request = await self._lock(ctx, approval_id)
        approval.status = ApprovalStatus.REJECTED
        approval.decided_by_user_id = ctx.user.id
        approval.decided_by = ctx.user
        approval.decided_at = utcnow()
        approval.decision_reason = reason
        await self._history(
            approval, ctx, ApprovalAction.REJECTED, reason, {"sequence": approval.sequence}
        )
        await self._cancel_others(
            request,
            approval.id,
            actor_user_id=ctx.user.id,
            reason="Another approver rejected the request",
        )
        if request.status == RequestStatus.PENDING_APPROVAL:
            transition(request, RequestStatus.REJECTED)
        await self.audit.record(
            event_type=AuditEvent.APPROVAL_REJECTED,
            entity_type=AuditEntity.APPROVAL,
            entity_id=approval.id,
            organization_id=ctx.organization_id,
            actor_user_id=ctx.user.id,
            details={
                "request_id": str(request.id),
                "reference": request.reference,
                "reason": reason,
            },
        )
        await NotificationService(self.session, settings=self.settings).request_rejected(
            request, ctx.user, reason
        )
        await emit_event(
            self.session,
            ctx.organization_id,
            "approval.decided",
            {
                "approval_id": str(approval.id),
                "request_id": str(request.id),
                "reference": request.reference,
                "decision": "rejected",
                "reason": reason,
            },
        )
        await emit_event(
            self.session,
            ctx.organization_id,
            "request.rejected",
            {"request_id": str(request.id), "reference": request.reference, "reason": reason},
        )
        await self.session.commit()
        if request.current_execution_id:
            await dispatch_execution(self.session, request.current_execution_id)
        return await self.get(ctx, approval_id)

    async def request_information(
        self, ctx: OrgContext, approval_id: uuid.UUID, message: str
    ) -> ApprovalRequest:
        from app.modules.integrations.webhooks import emit_event
        from app.modules.notifications.service import NotificationService
        from app.modules.workflows.engine import WorkflowEngine

        approval, request = await self._lock(ctx, approval_id)
        approval.status = ApprovalStatus.INFO_REQUESTED
        approval.decided_by_user_id = ctx.user.id
        approval.decided_by = ctx.user
        approval.decided_at = utcnow()
        approval.decision_reason = message
        await self._history(approval, ctx, ApprovalAction.INFO_REQUESTED, message)
        await self._cancel_others(
            request,
            approval.id,
            actor_user_id=ctx.user.id,
            reason="Information requested from the submitter",
        )
        if request.status == RequestStatus.PENDING_APPROVAL:
            transition(request, RequestStatus.NEEDS_INFORMATION)
        request.information_request = message
        request.information_requested_by_user_id = ctx.user.id
        request.information_requested_at = utcnow()
        await WorkflowEngine(self.session, settings=self.settings).pause_for_information(request)
        await self.audit.record(
            event_type=AuditEvent.APPROVAL_INFORMATION_REQUESTED,
            entity_type=AuditEntity.APPROVAL,
            entity_id=approval.id,
            organization_id=ctx.organization_id,
            actor_user_id=ctx.user.id,
            details={
                "request_id": str(request.id),
                "reference": request.reference,
                "message": message[:500],
            },
        )
        await NotificationService(self.session, settings=self.settings).information_requested(
            request, requested_by=ctx.user, message=message
        )
        await emit_event(
            self.session,
            ctx.organization_id,
            "request.needs_information",
            {"request_id": str(request.id), "reference": request.reference, "message": message},
        )
        await self.session.commit()
        return await self.get(ctx, approval_id)

    async def comment(self, ctx: OrgContext, approval_id: uuid.UUID, text: str) -> ApprovalRequest:
        approval = await self.get(ctx, approval_id)
        await self._history(approval, ctx, ApprovalAction.COMMENTED, text)
        await self.audit.record(
            event_type=AuditEvent.APPROVAL_COMMENTED,
            entity_type=AuditEntity.APPROVAL,
            entity_id=approval.id,
            organization_id=ctx.organization_id,
            actor_user_id=ctx.user.id,
            details={"request_id": str(approval.request_id)},
        )
        await self.session.commit()
        return await self.get(ctx, approval_id)

    # ── Bulk state changes (workflow / request lifecycle) ────────────────────
    async def _cancel_others(
        self,
        request: OperationRequest,
        keep_id: uuid.UUID,
        *,
        actor_user_id: uuid.UUID | None,
        reason: str,
    ) -> None:
        others = (
            (
                await self.session.execute(
                    select(ApprovalRequest).where(
                        ApprovalRequest.request_id == request.id,
                        ApprovalRequest.id != keep_id,
                        ApprovalRequest.status == ApprovalStatus.PENDING,
                    )
                )
            )
            .scalars()
            .all()
        )
        for other in others:
            other.status = ApprovalStatus.CANCELLED
            other.decision_reason = reason
            self.session.add(
                ApprovalHistory(
                    organization_id=request.organization_id,
                    approval_request_id=other.id,
                    request_id=request.id,
                    actor_user_id=actor_user_id,
                    action=ApprovalAction.CANCELLED,
                    comment=reason,
                    channel="workflow",
                )
            )

    async def cancel_pending(
        self, request: OperationRequest, *, actor_user_id: uuid.UUID | None, reason: str
    ) -> int:
        pending = (
            (
                await self.session.execute(
                    select(ApprovalRequest).where(
                        ApprovalRequest.request_id == request.id,
                        ApprovalRequest.status == ApprovalStatus.PENDING,
                    )
                )
            )
            .scalars()
            .all()
        )
        for approval in pending:
            approval.status = ApprovalStatus.CANCELLED
            approval.decision_reason = reason
            self.session.add(
                ApprovalHistory(
                    organization_id=request.organization_id,
                    approval_request_id=approval.id,
                    request_id=request.id,
                    actor_user_id=actor_user_id,
                    action=ApprovalAction.CANCELLED,
                    comment=reason,
                    channel="workflow",
                )
            )
            await self.audit.record(
                event_type=AuditEvent.APPROVAL_CANCELLED,
                entity_type=AuditEntity.APPROVAL,
                entity_id=approval.id,
                organization_id=request.organization_id,
                actor_user_id=actor_user_id,
                details={"request_id": str(request.id), "reason": reason},
            )
        await self.session.flush()
        return len(pending)

    async def mark_info_requested(
        self, request: OperationRequest, *, actor_user_id: uuid.UUID, message: str
    ) -> None:
        pending = (
            (
                await self.session.execute(
                    select(ApprovalRequest).where(
                        ApprovalRequest.request_id == request.id,
                        ApprovalRequest.status == ApprovalStatus.PENDING,
                    )
                )
            )
            .scalars()
            .all()
        )
        for approval in pending:
            approval.status = ApprovalStatus.INFO_REQUESTED
            approval.decided_by_user_id = actor_user_id
            approval.decided_at = utcnow()
            approval.decision_reason = message
            self.session.add(
                ApprovalHistory(
                    organization_id=request.organization_id,
                    approval_request_id=approval.id,
                    request_id=request.id,
                    actor_user_id=actor_user_id,
                    action=ApprovalAction.INFO_REQUESTED,
                    comment=message,
                )
            )
        await self.session.flush()

    async def for_execution(self, execution_id: uuid.UUID) -> builtins.list[ApprovalRequest]:
        return list(
            (
                await self.session.execute(
                    select(ApprovalRequest)
                    .options(selectinload(ApprovalRequest.decided_by))
                    .where(ApprovalRequest.execution_id == execution_id)
                    .order_by(ApprovalRequest.sequence.asc(), ApprovalRequest.created_at.asc())
                )
            )
            .scalars()
            .all()
        )

    async def approvers_summary(self, request_id: uuid.UUID) -> builtins.list[dict[str, Any]]:
        rows = (
            (
                await self.session.execute(
                    select(ApprovalRequest)
                    .options(selectinload(ApprovalRequest.decided_by))
                    .where(
                        ApprovalRequest.request_id == request_id,
                        ApprovalRequest.status == ApprovalStatus.APPROVED,
                    )
                    .order_by(ApprovalRequest.sequence.asc())
                )
            )
            .scalars()
            .all()
        )
        return [
            {
                "sequence": a.sequence,
                "role": a.required_role.value,
                "user_id": str(a.decided_by_user_id) if a.decided_by_user_id else None,
                "name": a.decided_by.full_name if a.decided_by else None,
                "decided_at": a.decided_at.isoformat() if a.decided_at else None,
            }
            for a in rows
        ]


def user_brief(user: User | None) -> dict[str, Any] | None:
    if user is None:
        return None
    return {"id": str(user.id), "email": user.email, "full_name": user.full_name}

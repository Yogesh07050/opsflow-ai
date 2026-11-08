"""In-app notifications (idempotent per dedupe key) with optional e-mail delivery."""

from __future__ import annotations

import uuid
from collections.abc import Iterable
from typing import Any

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import OrgContext
from app.core.config import Settings, get_settings
from app.core.exceptions import NotFoundError
from app.core.pagination import PageParams, paginate_statement
from app.core.permissions import Role
from app.core.time import utcnow
from app.modules.approvals.models import ApprovalRequest
from app.modules.auth.models import User
from app.modules.notifications.models import EmailStatus, Notification, NotificationKind
from app.modules.operations.models import OperationRequest
from app.modules.organizations.models import MemberStatus, OrganizationMember
from app.workers.dispatch import dispatch_notification_email


class NotificationService:
    def __init__(self, session: AsyncSession, *, settings: Settings | None = None) -> None:
        self.session = session
        self.settings = settings or get_settings()

    # ── Core ─────────────────────────────────────────────────────────────────
    async def notify(
        self,
        organization_id: uuid.UUID,
        user_ids: Iterable[uuid.UUID],
        *,
        kind: NotificationKind,
        title: str,
        body: str,
        dedupe_key: str,
        request: OperationRequest | None = None,
        approval: ApprovalRequest | None = None,
        payload: dict[str, Any] | None = None,
        email: bool = True,
    ) -> list[Notification]:
        created: list[Notification] = []
        for user_id in dict.fromkeys(user_ids):  # unique, order preserved
            key = f"{dedupe_key}:{user_id}"
            exists = (
                await self.session.execute(
                    select(Notification.id).where(
                        Notification.organization_id == organization_id,
                        Notification.dedupe_key == key,
                    )
                )
            ).scalar_one_or_none()
            if exists is not None:
                continue
            notification = Notification(
                organization_id=organization_id,
                user_id=user_id,
                kind=kind,
                title=title[:200],
                body=body,
                request_id=request.id if request else None,
                approval_request_id=approval.id if approval else None,
                payload=payload,
                dedupe_key=key,
                email_status=EmailStatus.QUEUED if email else EmailStatus.NOT_SENT,
            )
            self.session.add(notification)
            created.append(notification)
        await self.session.flush()
        if email:
            for notification in created:
                await dispatch_notification_email(self.session, notification.id)
        return created

    async def role_user_ids(
        self, organization_id: uuid.UUID, roles: Iterable[Role]
    ) -> list[uuid.UUID]:
        rows = (
            (
                await self.session.execute(
                    select(OrganizationMember.user_id).where(
                        OrganizationMember.organization_id == organization_id,
                        OrganizationMember.status == MemberStatus.ACTIVE,
                        OrganizationMember.role.in_(list(roles)),
                    )
                )
            )
            .scalars()
            .all()
        )
        return list(rows)

    # ── Domain helpers ───────────────────────────────────────────────────────
    async def approval_requested(
        self,
        request: OperationRequest,
        approval: ApprovalRequest,
        recipient_ids: Iterable[uuid.UUID],
    ) -> list[Notification]:
        amount = f" for {request.amount} {request.currency}" if request.amount is not None else ""
        return await self.notify(
            request.organization_id,
            recipient_ids,
            kind=NotificationKind.APPROVAL_REQUESTED,
            title=f"Approval needed: {request.reference} — {request.title}",
            body=(
                f"{request.submitted_by.full_name} submitted a {request.request_type.value.replace('_', ' ').lower()}"
                f"{amount}. Your decision is required (tier {approval.sequence}, {approval.required_role.value})."
            ),
            dedupe_key=f"approval_requested:{approval.id}",
            request=request,
            approval=approval,
            payload={
                "approval_id": str(approval.id),
                "request_id": str(request.id),
                "reference": request.reference,
            },
        )

    async def information_requested(
        self, request: OperationRequest, *, requested_by: User | None, message: str
    ) -> list[Notification]:
        who = requested_by.full_name if requested_by else "The validation rules"
        return await self.notify(
            request.organization_id,
            [request.submitted_by_user_id],
            kind=NotificationKind.INFORMATION_REQUESTED,
            title=f"More information needed: {request.reference}",
            body=f'{who} asked for more information on "{request.title}":\n\n{message}',
            dedupe_key=f"information_requested:{request.id}:{request.resubmission_count}:{utcnow().timestamp():.0f}",
            request=request,
            payload={
                "request_id": str(request.id),
                "reference": request.reference,
                "message": message,
            },
        )

    async def request_rejected(
        self, request: OperationRequest, actor: User, reason: str
    ) -> list[Notification]:
        return await self.notify(
            request.organization_id,
            [request.submitted_by_user_id],
            kind=NotificationKind.REQUEST_REJECTED,
            title=f"Rejected: {request.reference} — {request.title}",
            body=f"{actor.full_name} rejected the request.\n\nReason: {reason}",
            dedupe_key=f"request_rejected:{request.id}:{request.resubmission_count}",
            request=request,
            payload={
                "request_id": str(request.id),
                "reference": request.reference,
                "reason": reason,
            },
        )

    async def request_approved(
        self, request: OperationRequest, approvers: list[dict[str, Any]]
    ) -> list[Notification]:
        names = ", ".join(a.get("name") or a.get("role", "") for a in approvers) or "the approvers"
        return await self.notify(
            request.organization_id,
            [request.submitted_by_user_id],
            kind=NotificationKind.REQUEST_STATUS_CHANGED,
            title=f"Approved: {request.reference} — {request.title}",
            body=f"Your request was approved by {names}. The workflow is now completing the remaining steps.",
            dedupe_key=f"request_approved:{request.id}:{request.resubmission_count}",
            request=request,
            payload={"request_id": str(request.id), "reference": request.reference},
        )

    async def request_completed(
        self,
        request: OperationRequest,
        *,
        record_reference: str | None,
        extra_recipients: Iterable[uuid.UUID] = (),
    ) -> list[Notification]:
        record = f" Record created: {record_reference}." if record_reference else ""
        return await self.notify(
            request.organization_id,
            [request.submitted_by_user_id, *extra_recipients],
            kind=NotificationKind.REQUEST_COMPLETED,
            title=f"Completed: {request.reference} — {request.title}",
            body=f"The request has completed its workflow.{record}",
            dedupe_key=f"request_completed:{request.id}",
            request=request,
            payload={
                "request_id": str(request.id),
                "reference": request.reference,
                "record_reference": record_reference,
            },
        )

    async def request_failed(
        self, request: OperationRequest, error: str, *, attempt: int
    ) -> list[Notification]:
        admins = await self.role_user_ids(request.organization_id, [Role.OWNER, Role.ADMIN])
        return await self.notify(
            request.organization_id,
            admins,
            kind=NotificationKind.REQUEST_FAILED,
            title=f"Workflow failed: {request.reference}",
            body=f'The workflow for "{request.title}" failed and needs attention.\n\n{error}',
            dedupe_key=f"request_failed:{request.id}:{attempt}",
            request=request,
            payload={"request_id": str(request.id), "reference": request.reference, "error": error},
        )

    async def expense_recorded(
        self, request: OperationRequest, expense_reference: str
    ) -> list[Notification]:
        finance = await self.role_user_ids(request.organization_id, [Role.OWNER, Role.ADMIN])
        return await self.notify(
            request.organization_id,
            finance,
            kind=NotificationKind.EXPENSE_RECORDED,
            title=f"Expense recorded: {expense_reference}",
            body=(
                f'{request.submitted_by.full_name}\'s expense "{request.title}" ({request.amount} {request.currency}) '
                "is approved and in the register. Reimbursement is handled outside OpsFlow."
            ),
            dedupe_key=f"expense_recorded:{request.id}",
            request=request,
            payload={"request_id": str(request.id), "reference": request.reference},
        )

    async def vendor_created(
        self, request: OperationRequest, vendor_name: str
    ) -> list[Notification]:
        procurement = await self.role_user_ids(request.organization_id, [Role.OWNER, Role.ADMIN])
        return await self.notify(
            request.organization_id,
            procurement,
            kind=NotificationKind.VENDOR_CREATED,
            title=f"Vendor created: {vendor_name}",
            body=f"{vendor_name} was approved and added to the vendor register from {request.reference}.",
            dedupe_key=f"vendor_created:{request.id}",
            request=request,
            payload={"request_id": str(request.id), "reference": request.reference},
        )

    # ── Inbox ────────────────────────────────────────────────────────────────
    async def list(
        self, ctx: OrgContext, params: PageParams, *, unread_only: bool = False
    ) -> tuple[list[Notification], int]:
        stmt = (
            select(Notification)
            .where(
                Notification.organization_id == ctx.organization_id,
                Notification.user_id == ctx.user.id,
            )
            .order_by(Notification.created_at.desc())
        )
        if unread_only:
            stmt = stmt.where(Notification.read_at.is_(None))
        return await paginate_statement(self.session, stmt, params)

    async def unread_count(self, ctx: OrgContext) -> int:
        return int(
            (
                await self.session.execute(
                    select(func.count()).where(
                        Notification.organization_id == ctx.organization_id,
                        Notification.user_id == ctx.user.id,
                        Notification.read_at.is_(None),
                    )
                )
            ).scalar_one()
        )

    async def mark_read(self, ctx: OrgContext, notification_id: uuid.UUID) -> Notification:
        notification = (
            await self.session.execute(
                select(Notification).where(
                    Notification.id == notification_id,
                    Notification.organization_id == ctx.organization_id,
                    Notification.user_id == ctx.user.id,
                )
            )
        ).scalar_one_or_none()
        if notification is None:
            raise NotFoundError("Notification not found", code="notification_not_found")
        if notification.read_at is None:
            notification.read_at = utcnow()
            await self.session.commit()
        return notification

    async def mark_all_read(self, ctx: OrgContext) -> int:
        rows = (
            (
                await self.session.execute(
                    select(Notification).where(
                        Notification.organization_id == ctx.organization_id,
                        Notification.user_id == ctx.user.id,
                        Notification.read_at.is_(None),
                    )
                )
            )
            .scalars()
            .all()
        )
        now = utcnow()
        for notification in rows:
            notification.read_at = now
        await self.session.commit()
        return len(rows)

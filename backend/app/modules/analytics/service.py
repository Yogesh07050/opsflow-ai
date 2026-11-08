"""Dashboard metrics computed with SQL aggregates over the tenant's real data."""

from __future__ import annotations

from datetime import date, datetime, time
from decimal import Decimal
from typing import Any

from sqlalchemy import Select, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import OrgContext
from app.core.permissions import Permission, Role
from app.core.time import utcnow
from app.modules.analytics.schemas import (
    AnalyticsFilters,
    ApprovalMetrics,
    ApproverStat,
    CountByKey,
    DailyPoint,
    OperationsMetrics,
    OverviewMetrics,
)
from app.modules.approvals.models import ApprovalRequest, ApprovalStatus
from app.modules.auth.models import User
from app.modules.operations.models import OperationRequest, RequestStatus

IN_PROGRESS = (
    RequestStatus.SUBMITTED,
    RequestStatus.PROCESSING,
    RequestStatus.VALIDATING,
    RequestStatus.NEEDS_INFORMATION,
    RequestStatus.PENDING_APPROVAL,
    RequestStatus.APPROVED,
)


def _epoch_diff(end: Any, start: Any) -> Any:
    return func.extract("epoch", end - start)


class AnalyticsService:
    def __init__(self, session: AsyncSession) -> None:
        self.session = session

    def _scope(self, ctx: OrgContext, filters: AnalyticsFilters, stmt: Select[Any]) -> Select[Any]:
        stmt = stmt.where(OperationRequest.organization_id == ctx.organization_id)
        if not ctx.has(Permission.ANALYTICS_VIEW):
            stmt = stmt.where(OperationRequest.submitted_by_user_id == ctx.user.id)
        if filters.request_type:
            stmt = stmt.where(OperationRequest.request_type == filters.request_type)
        if filters.date_from:
            stmt = stmt.where(
                OperationRequest.created_at >= datetime.combine(filters.date_from, time.min)
            )
        if filters.date_to:
            stmt = stmt.where(
                OperationRequest.created_at <= datetime.combine(filters.date_to, time.max)
            )
        return stmt

    async def overview(self, ctx: OrgContext, filters: AnalyticsFilters) -> OverviewMetrics:
        base = self._scope(ctx, filters, select(OperationRequest.id))
        scoped_ids = base.subquery()

        totals = (
            await self.session.execute(
                select(
                    func.count(),
                    func.count().filter(OperationRequest.status == RequestStatus.PENDING_APPROVAL),
                    func.count().filter(OperationRequest.status == RequestStatus.COMPLETED),
                    func.count().filter(OperationRequest.status == RequestStatus.FAILED),
                    func.count().filter(OperationRequest.status == RequestStatus.REJECTED),
                    func.count().filter(OperationRequest.status.in_(IN_PROGRESS)),
                    func.avg(
                        _epoch_diff(OperationRequest.completed_at, OperationRequest.submitted_at)
                    ).filter(OperationRequest.status == RequestStatus.COMPLETED),
                    func.coalesce(
                        func.sum(OperationRequest.amount).filter(
                            OperationRequest.status == RequestStatus.COMPLETED
                        ),
                        0,
                    ),
                ).where(OperationRequest.id.in_(select(scoped_ids.c.id)))
            )
        ).one()

        approvals = (
            await self.session.execute(
                select(
                    func.avg(
                        _epoch_diff(ApprovalRequest.decided_at, ApprovalRequest.created_at)
                    ).filter(ApprovalRequest.decided_at.is_not(None)),
                    func.count().filter(ApprovalRequest.status == ApprovalStatus.APPROVED),
                    func.count().filter(
                        ApprovalRequest.status.in_(
                            [ApprovalStatus.APPROVED, ApprovalStatus.REJECTED]
                        )
                    ),
                ).where(ApprovalRequest.request_id.in_(select(scoped_ids.c.id)))
            )
        ).one()

        by_type = (
            await self.session.execute(
                select(
                    OperationRequest.request_type,
                    func.count(),
                    func.coalesce(func.sum(OperationRequest.amount), 0),
                )
                .where(OperationRequest.id.in_(select(scoped_ids.c.id)))
                .group_by(OperationRequest.request_type)
            )
        ).all()
        by_status = (
            await self.session.execute(
                select(OperationRequest.status, func.count())
                .where(OperationRequest.id.in_(select(scoped_ids.c.id)))
                .group_by(OperationRequest.status)
            )
        ).all()

        decided = int(approvals[2] or 0)
        return OverviewMetrics(
            total_requests=int(totals[0]),
            pending_approval=int(totals[1]),
            completed=int(totals[2]),
            failed=int(totals[3]),
            rejected=int(totals[4]),
            in_progress=int(totals[5]),
            avg_processing_seconds=float(totals[6]) if totals[6] is not None else None,
            avg_approval_turnaround_seconds=float(approvals[0])
            if approvals[0] is not None
            else None,
            approval_rate=(int(approvals[1]) / decided) if decided else None,
            total_amount_completed=Decimal(str(totals[7])),
            by_type=[
                CountByKey(key=t.value, count=int(c), amount=Decimal(str(a))) for t, c, a in by_type
            ],
            by_status=[CountByKey(key=s.value, count=int(c)) for s, c in by_status],
            period_start=filters.date_from,
            period_end=filters.date_to,
        )

    async def operations(self, ctx: OrgContext, filters: AnalyticsFilters) -> OperationsMetrics:
        scoped_ids = self._scope(ctx, filters, select(OperationRequest.id)).subquery()
        in_scope = OperationRequest.id.in_(select(scoped_ids.c.id))

        created_day = func.date(OperationRequest.created_at)
        created_rows = (
            await self.session.execute(
                select(created_day, func.count())
                .where(in_scope)
                .group_by(created_day)
                .order_by(created_day)
            )
        ).all()
        completed_day = func.date(OperationRequest.completed_at)
        completed_rows = (
            await self.session.execute(
                select(completed_day, func.count())
                .where(in_scope, OperationRequest.completed_at.is_not(None))
                .group_by(completed_day)
            )
        ).all()
        rejected_day = func.date(OperationRequest.decided_at)
        rejected_rows = (
            await self.session.execute(
                select(rejected_day, func.count())
                .where(in_scope, OperationRequest.status == RequestStatus.REJECTED)
                .group_by(rejected_day)
            )
        ).all()
        days: dict[date, DailyPoint] = {}
        for day, count in created_rows:
            days.setdefault(
                day, DailyPoint(day=day, created=0, completed=0, rejected=0)
            ).created = int(count)
        for day, count in completed_rows:
            days.setdefault(
                day, DailyPoint(day=day, created=0, completed=0, rejected=0)
            ).completed = int(count)
        for day, count in rejected_rows:
            days.setdefault(
                day, DailyPoint(day=day, created=0, completed=0, rejected=0)
            ).rejected = int(count)

        by_category = (
            await self.session.execute(
                select(
                    func.coalesce(OperationRequest.category, "Uncategorised"),
                    func.count(),
                    func.coalesce(func.sum(OperationRequest.amount), 0),
                )
                .where(in_scope)
                .group_by(OperationRequest.category)
                .order_by(func.count().desc())
                .limit(10)
            )
        ).all()
        by_priority = (
            await self.session.execute(
                select(OperationRequest.priority, func.count())
                .where(in_scope)
                .group_by(OperationRequest.priority)
            )
        ).all()
        top_submitters = (
            await self.session.execute(
                select(User.full_name, func.count())
                .select_from(OperationRequest)
                .join(User, User.id == OperationRequest.submitted_by_user_id)
                .where(in_scope)
                .group_by(User.full_name)
                .order_by(func.count().desc())
                .limit(5)
            )
        ).all()
        return OperationsMetrics(
            series=sorted(days.values(), key=lambda p: p.day),
            by_category=[
                CountByKey(key=str(k), count=int(c), amount=Decimal(str(a)))
                for k, c, a in by_category
            ],
            by_priority=[CountByKey(key=p.value, count=int(c)) for p, c in by_priority],
            top_submitters=[CountByKey(key=str(n), count=int(c)) for n, c in top_submitters],
        )

    async def approvals(self, ctx: OrgContext, filters: AnalyticsFilters) -> ApprovalMetrics:
        scoped_ids = self._scope(ctx, filters, select(OperationRequest.id)).subquery()
        in_scope = ApprovalRequest.request_id.in_(select(scoped_ids.c.id))
        turnaround = _epoch_diff(ApprovalRequest.decided_at, ApprovalRequest.created_at)

        totals = (
            await self.session.execute(
                select(
                    func.count().filter(ApprovalRequest.status == ApprovalStatus.PENDING),
                    func.count().filter(
                        ApprovalRequest.status.in_(
                            [ApprovalStatus.APPROVED, ApprovalStatus.REJECTED]
                        )
                    ),
                    func.count().filter(ApprovalRequest.status == ApprovalStatus.APPROVED),
                    func.count().filter(ApprovalRequest.status == ApprovalStatus.REJECTED),
                    func.count().filter(ApprovalRequest.status == ApprovalStatus.INFO_REQUESTED),
                    func.avg(turnaround).filter(ApprovalRequest.decided_at.is_not(None)),
                    func.percentile_cont(0.5)
                    .within_group(turnaround)
                    .filter(ApprovalRequest.decided_at.is_not(None)),
                    func.min(ApprovalRequest.created_at).filter(
                        ApprovalRequest.status == ApprovalStatus.PENDING
                    ),
                ).where(in_scope)
            )
        ).one()

        by_approver = (
            await self.session.execute(
                select(
                    User.id,
                    User.full_name,
                    func.count(),
                    func.count().filter(ApprovalRequest.status == ApprovalStatus.APPROVED),
                    func.count().filter(ApprovalRequest.status == ApprovalStatus.REJECTED),
                    func.avg(turnaround),
                )
                .select_from(ApprovalRequest)
                .join(User, User.id == ApprovalRequest.decided_by_user_id)
                .where(in_scope, ApprovalRequest.decided_at.is_not(None))
                .group_by(User.id, User.full_name)
                .order_by(func.count().desc())
                .limit(10)
            )
        ).all()
        pending_by_role = (
            await self.session.execute(
                select(ApprovalRequest.required_role, func.count())
                .where(in_scope, ApprovalRequest.status == ApprovalStatus.PENDING)
                .group_by(ApprovalRequest.required_role)
            )
        ).all()
        oldest = totals[7]
        return ApprovalMetrics(
            pending=int(totals[0]),
            decided=int(totals[1]),
            approved=int(totals[2]),
            rejected=int(totals[3]),
            info_requested=int(totals[4]),
            avg_turnaround_seconds=float(totals[5]) if totals[5] is not None else None,
            median_turnaround_seconds=float(totals[6]) if totals[6] is not None else None,
            oldest_pending_age_seconds=(utcnow() - oldest).total_seconds() if oldest else None,
            by_approver=[
                ApproverStat(
                    user_id=str(uid),
                    name=name,
                    decided=int(d),
                    approved=int(a),
                    rejected=int(r),
                    avg_turnaround_seconds=float(t) if t is not None else None,
                )
                for uid, name, d, a, r, t in by_approver
            ],
            pending_by_role=[
                CountByKey(key=Role(role).value, count=int(c)) for role, c in pending_by_role
            ],
        )

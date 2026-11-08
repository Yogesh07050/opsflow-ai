from __future__ import annotations

from datetime import date
from decimal import Decimal

from pydantic import BaseModel, Field

from app.modules.operations.models import RequestType


class AnalyticsFilters(BaseModel):
    date_from: date | None = None
    date_to: date | None = None
    request_type: RequestType | None = None


class CountByKey(BaseModel):
    key: str
    count: int
    amount: Decimal | None = None


class OverviewMetrics(BaseModel):
    total_requests: int
    pending_approval: int
    completed: int
    failed: int
    rejected: int
    in_progress: int
    avg_processing_seconds: float | None = Field(
        description="Submitted → completed, completed requests only"
    )
    avg_approval_turnaround_seconds: float | None = Field(description="Approval created → decided")
    approval_rate: float | None = Field(description="approved / decided approvals")
    total_amount_completed: Decimal
    by_type: list[CountByKey]
    by_status: list[CountByKey]
    period_start: date | None
    period_end: date | None


class DailyPoint(BaseModel):
    day: date
    created: int
    completed: int
    rejected: int


class OperationsMetrics(BaseModel):
    series: list[DailyPoint]
    by_category: list[CountByKey]
    by_priority: list[CountByKey]
    top_submitters: list[CountByKey]


class ApproverStat(BaseModel):
    user_id: str
    name: str
    decided: int
    approved: int
    rejected: int
    avg_turnaround_seconds: float | None


class ApprovalMetrics(BaseModel):
    pending: int
    decided: int
    approved: int
    rejected: int
    info_requested: int
    avg_turnaround_seconds: float | None
    median_turnaround_seconds: float | None
    oldest_pending_age_seconds: float | None
    by_approver: list[ApproverStat]
    pending_by_role: list[CountByKey]

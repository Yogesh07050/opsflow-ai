from __future__ import annotations

from datetime import date
from typing import Any

from fastapi import APIRouter

from app.api.deps import CurrentOrg, DbSession
from app.core.schemas import ErrorResponse
from app.modules.analytics.schemas import (
    AnalyticsFilters,
    ApprovalMetrics,
    OperationsMetrics,
    OverviewMetrics,
)
from app.modules.analytics.service import AnalyticsService
from app.modules.operations.models import RequestType

router = APIRouter(prefix="/analytics", tags=["analytics"])
_ERRORS: dict[int | str, dict[str, Any]] = {
    401: {"model": ErrorResponse},
    403: {"model": ErrorResponse},
}


def _filters(
    date_from: date | None, date_to: date | None, request_type: RequestType | None
) -> AnalyticsFilters:
    return AnalyticsFilters(date_from=date_from, date_to=date_to, request_type=request_type)


@router.get(
    "/overview", response_model=OverviewMetrics, responses=_ERRORS, summary="Headline metrics"
)
async def overview(
    ctx: CurrentOrg,
    db: DbSession,
    date_from: date | None = None,
    date_to: date | None = None,
    request_type: RequestType | None = None,
) -> OverviewMetrics:
    return await AnalyticsService(db).overview(ctx, _filters(date_from, date_to, request_type))


@router.get(
    "/operations",
    response_model=OperationsMetrics,
    responses=_ERRORS,
    summary="Volume over time, categories, submitters",
)
async def operations(
    ctx: CurrentOrg,
    db: DbSession,
    date_from: date | None = None,
    date_to: date | None = None,
    request_type: RequestType | None = None,
) -> OperationsMetrics:
    return await AnalyticsService(db).operations(ctx, _filters(date_from, date_to, request_type))


@router.get(
    "/approvals",
    response_model=ApprovalMetrics,
    responses=_ERRORS,
    summary="Approval turnaround and workload",
)
async def approvals(
    ctx: CurrentOrg,
    db: DbSession,
    date_from: date | None = None,
    date_to: date | None = None,
    request_type: RequestType | None = None,
) -> ApprovalMetrics:
    return await AnalyticsService(db).approvals(ctx, _filters(date_from, date_to, request_type))

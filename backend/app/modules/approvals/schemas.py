from __future__ import annotations

import uuid
from datetime import datetime
from decimal import Decimal
from typing import Any

from pydantic import BaseModel, Field

from app.core.permissions import Role
from app.core.schemas import ORMModel, UserBrief
from app.modules.approvals.models import ApprovalAction, ApprovalStatus
from app.modules.operations.models import RequestPriority, RequestStatus, RequestType


class ApprovalRequestBrief(ORMModel):
    id: uuid.UUID
    reference: str
    title: str
    request_type: RequestType
    status: RequestStatus
    priority: RequestPriority
    amount: Decimal | None
    currency: str | None
    category: str | None
    submitted_by: UserBrief
    submitted_at: datetime | None


class ApprovalHistoryRead(ORMModel):
    id: uuid.UUID
    action: ApprovalAction
    actor: UserBrief | None
    comment: str | None
    details: dict[str, Any] | None
    created_at: datetime


class ApprovalListItem(ORMModel):
    id: uuid.UUID
    request: ApprovalRequestBrief
    sequence: int
    required_role: Role
    assigned_to: UserBrief | None
    status: ApprovalStatus
    policy_rule: dict[str, Any] | None
    decided_by: UserBrief | None
    decided_at: datetime | None
    decision_reason: str | None
    due_at: datetime | None
    created_at: datetime
    updated_at: datetime
    can_decide: bool = False


class ApprovalRead(ApprovalListItem):
    history: list[ApprovalHistoryRead]


class DecisionPayload(BaseModel):
    comment: str | None = Field(default=None, max_length=2000)


class RejectPayload(BaseModel):
    reason: str = Field(min_length=3, max_length=2000)


class InfoRequestPayload(BaseModel):
    message: str = Field(min_length=5, max_length=2000)


class CommentPayload(BaseModel):
    comment: str = Field(min_length=1, max_length=2000)

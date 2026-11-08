from __future__ import annotations

import uuid
from datetime import datetime
from decimal import Decimal
from typing import Any

from pydantic import BaseModel

from app.core.schemas import ORMModel
from app.modules.purchases.models import PurchaseStatus


class PurchaseRecordRead(ORMModel):
    id: uuid.UUID
    request_id: uuid.UUID
    reference: str
    title: str
    description: str | None
    vendor_name: str | None
    vendor_id: uuid.UUID | None
    amount: Decimal
    currency: str
    category: str | None
    line_items: list[dict[str, Any]]
    requested_by_user_id: uuid.UUID
    approvals: list[dict[str, Any]]
    approved_at: datetime | None
    status: PurchaseStatus
    created_at: datetime
    updated_at: datetime


class PurchaseStatusUpdate(BaseModel):
    status: PurchaseStatus

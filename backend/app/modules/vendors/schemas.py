from __future__ import annotations

import uuid
from datetime import datetime
from typing import Any

from pydantic import BaseModel

from app.core.schemas import ORMModel
from app.modules.vendors.models import VendorStatus


class VendorRead(ORMModel):
    id: uuid.UUID
    legal_name: str
    trading_name: str | None
    registration_number: str | None
    tax_id: str | None
    country: str | None
    category: str | None
    contact_name: str | None
    contact_email: str | None
    contact_phone: str | None
    address: str | None
    website: str | None
    payment_terms: str | None
    status: VendorStatus
    details: dict[str, Any]
    source_request_id: uuid.UUID | None
    created_at: datetime
    updated_at: datetime


class VendorStatusUpdate(BaseModel):
    status: VendorStatus

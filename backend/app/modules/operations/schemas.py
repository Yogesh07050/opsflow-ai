"""Request/response schemas for operation requests, including the per-type business data."""

from __future__ import annotations

import uuid
from datetime import date, datetime
from decimal import Decimal
from typing import Annotated, Any, Literal

from pydantic import BaseModel, EmailStr, Field, field_validator, model_validator

from app.core.schemas import ORMModel, UserBrief
from app.modules.operations.models import RequestPriority, RequestStatus, RequestType

Money = Annotated[Decimal, Field(gt=0, max_digits=18, decimal_places=2)]
Currency = Annotated[str, Field(min_length=3, max_length=3, pattern=r"^[A-Za-z]{3}$")]


class LineItem(BaseModel):
    description: str = Field(min_length=1, max_length=300)
    quantity: Decimal = Field(default=Decimal("1"), gt=0, max_digits=12, decimal_places=3)
    unit_price: Decimal | None = Field(default=None, ge=0, max_digits=18, decimal_places=2)


# ── Per-type business data ───────────────────────────────────────────────────


class PurchaseData(BaseModel):
    estimated_amount: Money
    currency: Currency = "USD"
    category: str = Field(min_length=1, max_length=100)
    business_justification: str = Field(min_length=10, max_length=4000)
    vendor_name: str | None = Field(default=None, max_length=200)
    needed_by: date | None = None
    items: list[LineItem] = Field(default_factory=list, max_length=50)

    @field_validator("currency")
    @classmethod
    def _upper(cls, value: str) -> str:
        return value.upper()


class ExpenseData(BaseModel):
    amount: Money
    currency: Currency = "USD"
    merchant: str = Field(min_length=1, max_length=200)
    expense_date: date
    category: str = Field(min_length=1, max_length=100)
    tax_amount: Decimal | None = Field(default=None, ge=0, max_digits=18, decimal_places=2)
    payment_method: str | None = Field(default=None, max_length=50)
    notes: str | None = Field(default=None, max_length=2000)

    @field_validator("currency")
    @classmethod
    def _upper(cls, value: str) -> str:
        return value.upper()


class VendorData(BaseModel):
    legal_name: str = Field(min_length=2, max_length=200)
    trading_name: str | None = Field(default=None, max_length=200)
    registration_number: str | None = Field(default=None, max_length=100)
    tax_id: str | None = Field(default=None, max_length=100)
    country: str = Field(min_length=2, max_length=2, pattern=r"^[A-Za-z]{2}$")
    category: str | None = Field(default=None, max_length=100)
    contact_name: str | None = Field(default=None, max_length=200)
    contact_email: EmailStr
    contact_phone: str | None = Field(default=None, max_length=50)
    address: str | None = Field(default=None, max_length=1000)
    website: str | None = Field(default=None, max_length=255)
    payment_terms: str | None = Field(default=None, max_length=100)
    services_description: str | None = Field(default=None, max_length=2000)

    @field_validator("country")
    @classmethod
    def _upper(cls, value: str) -> str:
        return value.upper()

    @field_validator("contact_email")
    @classmethod
    def _lower(cls, value: str) -> str:
        return value.lower()


DATA_SCHEMAS: dict[RequestType, type[BaseModel]] = {
    RequestType.PURCHASE: PurchaseData,
    RequestType.EXPENSE: ExpenseData,
    RequestType.VENDOR_ONBOARDING: VendorData,
}


def validate_request_data(request_type: RequestType, data: dict[str, Any]) -> dict[str, Any]:
    """Validate the per-type payload and return a JSON-safe dict (Decimals as strings)."""
    model = DATA_SCHEMAS[request_type].model_validate(data)
    return model.model_dump(mode="json", exclude_none=True)


def denormalized_fields(request_type: RequestType, data: dict[str, Any]) -> dict[str, Any]:
    """amount / currency / category copied onto the request row for filtering and analytics."""
    if request_type == RequestType.PURCHASE:
        return {
            "amount": Decimal(str(data["estimated_amount"])),
            "currency": data["currency"],
            "category": data.get("category"),
        }
    if request_type == RequestType.EXPENSE:
        return {
            "amount": Decimal(str(data["amount"])),
            "currency": data["currency"],
            "category": data.get("category"),
        }
    return {"amount": None, "currency": None, "category": data.get("category")}


# ── API payloads ─────────────────────────────────────────────────────────────


class RequestCreate(BaseModel):
    request_type: RequestType
    title: str = Field(min_length=3, max_length=200)
    description: str = Field(default="", max_length=8000)
    priority: RequestPriority = RequestPriority.NORMAL
    data: dict[str, Any] = Field(default_factory=dict)
    document_ids: list[uuid.UUID] = Field(default_factory=list, max_length=20)
    submit: bool = False  # create + submit in one call

    @field_validator("title")
    @classmethod
    def _strip(cls, value: str) -> str:
        value = value.strip()
        if len(value) < 3:
            raise ValueError("Title must be at least 3 characters")
        return value


class RequestUpdate(BaseModel):
    title: str | None = Field(default=None, min_length=3, max_length=200)
    description: str | None = Field(default=None, max_length=8000)
    priority: RequestPriority | None = None
    data: dict[str, Any] | None = None
    document_ids: list[uuid.UUID] | None = Field(default=None, max_length=20)


class ResubmitRequest(RequestUpdate):
    message: str | None = Field(default=None, max_length=2000)


class InformationRequestPayload(BaseModel):
    message: str = Field(min_length=5, max_length=2000)


class CancelRequestPayload(BaseModel):
    reason: str | None = Field(default=None, max_length=1000)


class ValidationIssue(BaseModel):
    code: str
    message: str
    field: str | None = None
    severity: Literal["error", "warning"] = "error"


class ValidationResultRead(BaseModel):
    valid: bool
    issues: list[ValidationIssue] = Field(default_factory=list)
    approval_roles: list[str] = Field(default_factory=list)
    computed: dict[str, Any] = Field(default_factory=dict)
    explanation: str | None = None
    evaluated_at: datetime | None = None


class RequestListItem(ORMModel):
    id: uuid.UUID
    reference: str
    request_type: RequestType
    status: RequestStatus
    priority: RequestPriority
    title: str
    amount: Decimal | None
    currency: str | None
    category: str | None
    submitted_by: UserBrief
    submitted_at: datetime | None
    created_at: datetime
    updated_at: datetime


class RequestRead(RequestListItem):
    description: str
    data: dict[str, Any]
    ai_summary: str | None
    ai_classification: dict[str, Any] | None
    ai_missing_information: dict[str, Any] | None
    validation_result: dict[str, Any] | None
    information_request: str | None
    information_requested_at: datetime | None
    resubmission_count: int
    current_execution_id: uuid.UUID | None
    failure_reason: str | None
    decided_at: datetime | None
    completed_at: datetime | None
    cancelled_at: datetime | None
    allowed_actions: list[str] = Field(default_factory=list)


class TimelineEntry(BaseModel):
    at: datetime
    kind: Literal["audit", "step", "approval", "document"]
    title: str
    detail: str | None = None
    actor: UserBrief | None = None
    status: str | None = None
    data: dict[str, Any] | None = None


class RequestTimeline(BaseModel):
    request_id: uuid.UUID
    entries: list[TimelineEntry]


class RequestFilters(BaseModel):
    request_type: RequestType | None = None
    status: RequestStatus | None = None
    priority: RequestPriority | None = None
    search: str | None = Field(default=None, max_length=100)
    created_from: date | None = None
    created_to: date | None = None
    mine: bool = False

    @model_validator(mode="after")
    def _range(self) -> RequestFilters:
        if self.created_from and self.created_to and self.created_from > self.created_to:
            raise ValueError("created_from must be before created_to")
        return self

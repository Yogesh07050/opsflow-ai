"""Editable business policies per organisation.

Thresholds live in the database (``organizations.policies``), validated here and merged with
sensible demo defaults. Nothing in the workflow engine hard-codes an amount.
"""

from __future__ import annotations

from decimal import Decimal
from typing import Any

from pydantic import BaseModel, Field, field_validator, model_validator

from app.core.permissions import Role
from app.modules.documents.models import DocumentType


class ApprovalTier(BaseModel):
    """Applies when ``amount <= max_amount`` (``None`` = no upper bound). Roles approve in order."""

    max_amount: Decimal | None = Field(default=None, ge=0)
    roles: list[Role] = Field(min_length=1, max_length=4)
    label: str | None = Field(default=None, max_length=80)


class PurchasePolicy(BaseModel):
    currency: str = Field(default="USD", min_length=3, max_length=3)
    approval_tiers: list[ApprovalTier] = Field(
        default_factory=lambda: [
            ApprovalTier(max_amount=Decimal("500"), roles=[Role.MANAGER], label="Up to 500"),
            ApprovalTier(max_amount=Decimal("5000"), roles=[Role.MANAGER], label="501 - 5,000"),
            ApprovalTier(max_amount=None, roles=[Role.MANAGER, Role.OWNER], label="Above 5,000"),
        ],
        min_length=1,
    )
    quotation_required_above: Decimal | None = Field(default=Decimal("1000"), ge=0)
    max_amount: Decimal | None = Field(default=None, ge=0)
    allowed_categories: list[str] = Field(
        default_factory=lambda: [
            "Hardware",
            "Software & licences",
            "Office supplies",
            "Services",
            "Travel",
            "Marketing",
            "Other",
        ]
    )
    quotation_variance_tolerance: Decimal = Field(default=Decimal("0.10"), ge=0, le=1)

    @field_validator("currency")
    @classmethod
    def _upper(cls, value: str) -> str:
        return value.upper()

    @model_validator(mode="after")
    def _tiers_sorted(self) -> PurchasePolicy:
        bounded = [t for t in self.approval_tiers if t.max_amount is not None]
        unbounded = [t for t in self.approval_tiers if t.max_amount is None]
        if len(unbounded) > 1:
            raise ValueError("Only one approval tier may be unbounded (max_amount null)")
        bounded.sort(key=lambda t: t.max_amount or 0)
        self.approval_tiers = bounded + unbounded
        return self

    def tier_for(self, amount: Decimal) -> ApprovalTier:
        for tier in self.approval_tiers:
            if tier.max_amount is None or amount <= tier.max_amount:
                return tier
        return self.approval_tiers[-1]


class ExpensePolicy(BaseModel):
    currency: str = Field(default="USD", min_length=3, max_length=3)
    max_amount: Decimal = Field(default=Decimal("1000"), gt=0)
    receipt_required_above: Decimal = Field(default=Decimal("25"), ge=0)
    max_age_days: int = Field(default=90, ge=1, le=365)
    duplicate_window_days: int = Field(default=90, ge=1, le=365)
    approval_roles: list[Role] = Field(default_factory=lambda: [Role.MANAGER], min_length=1)
    allowed_categories: list[str] = Field(
        default_factory=lambda: [
            "Meals & entertainment",
            "Travel",
            "Accommodation",
            "Transport",
            "Office supplies",
            "Software",
            "Other",
        ]
    )

    @field_validator("currency")
    @classmethod
    def _upper(cls, value: str) -> str:
        return value.upper()


class VendorPolicy(BaseModel):
    required_documents: list[DocumentType] = Field(
        default_factory=lambda: [DocumentType.VENDOR_REGISTRATION]
    )
    required_fields: list[str] = Field(
        default_factory=lambda: ["legal_name", "country", "contact_email"]
    )
    approval_roles: list[Role] = Field(default_factory=lambda: [Role.MANAGER], min_length=1)
    categories: list[str] = Field(
        default_factory=lambda: [
            "Supplier",
            "Contractor",
            "Logistics",
            "Software",
            "Consulting",
            "Other",
        ]
    )


class OrganizationPolicies(BaseModel):
    purchase: PurchasePolicy = Field(default_factory=PurchasePolicy)
    expense: ExpensePolicy = Field(default_factory=ExpensePolicy)
    vendor: VendorPolicy = Field(default_factory=VendorPolicy)


def load_policies(stored: dict[str, Any] | None) -> OrganizationPolicies:
    """Merge what the organisation stored with the defaults (missing keys fall back)."""
    return OrganizationPolicies.model_validate(stored or {})


def dump_policies(policies: OrganizationPolicies) -> dict[str, Any]:
    return policies.model_dump(mode="json")

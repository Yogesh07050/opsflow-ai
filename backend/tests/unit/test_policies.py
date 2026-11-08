from __future__ import annotations

from decimal import Decimal

import pytest
from pydantic import ValidationError

from app.core.permissions import Role
from app.modules.operations.policies import (
    ApprovalTier,
    OrganizationPolicies,
    PurchasePolicy,
    dump_policies,
    load_policies,
)


def test_defaults_match_the_demo_thresholds() -> None:
    policies = load_policies(None)
    tiers = policies.purchase.approval_tiers
    assert [t.max_amount for t in tiers] == [Decimal("500"), Decimal("5000"), None]
    assert tiers[2].roles == [Role.MANAGER, Role.OWNER]
    assert policies.expense.max_amount == Decimal("1000")
    assert policies.vendor.required_documents[0].value == "VENDOR_REGISTRATION"


def test_tier_selection_is_inclusive_on_the_upper_bound() -> None:
    purchase = PurchasePolicy()
    assert purchase.tier_for(Decimal("500")).roles == [Role.MANAGER]
    assert purchase.tier_for(Decimal("500.01")).label == "501 - 5,000"
    assert purchase.tier_for(Decimal("5000")).roles == [Role.MANAGER]
    assert purchase.tier_for(Decimal("5000.01")).roles == [Role.MANAGER, Role.OWNER]
    assert purchase.tier_for(Decimal("1000000")).roles == [Role.MANAGER, Role.OWNER]


def test_tiers_are_sorted_and_only_one_unbounded() -> None:
    purchase = PurchasePolicy(
        approval_tiers=[
            ApprovalTier(max_amount=None, roles=[Role.OWNER]),
            ApprovalTier(max_amount=Decimal("100"), roles=[Role.MANAGER]),
        ]
    )
    assert [t.max_amount for t in purchase.approval_tiers] == [Decimal("100"), None]
    with pytest.raises(ValidationError):
        PurchasePolicy(
            approval_tiers=[
                ApprovalTier(max_amount=None, roles=[Role.OWNER]),
                ApprovalTier(max_amount=None, roles=[Role.MANAGER]),
            ]
        )


def test_partial_overrides_merge_with_defaults() -> None:
    policies = load_policies({"expense": {"max_amount": "250"}})
    assert policies.expense.max_amount == Decimal("250")
    assert policies.expense.receipt_required_above == Decimal("25")  # default kept
    assert policies.purchase.approval_tiers  # untouched section keeps defaults


def test_round_trip_is_json_safe() -> None:
    dumped = dump_policies(OrganizationPolicies())
    assert dumped["purchase"]["approval_tiers"][0]["max_amount"] == "500"
    assert OrganizationPolicies.model_validate(dumped) == OrganizationPolicies()

"""Reusable multi-user flows for end-to-end API tests."""

from __future__ import annotations

from collections.abc import Callable
from dataclasses import dataclass
from typing import Any

import httpx

from tests.conftest import API
from tests.fakes import QUOTATION_LINES, make_pdf, upload
from tests.helpers import Actor, OrgFixture, auth, invite_and_join, register_and_create_org


@dataclass
class Team:
    org: OrgFixture
    owner: Actor
    manager: Actor
    employee: Actor

    @property
    def id(self) -> str:
        return self.org.id


async def setup_team(
    client_factory: Callable[[], httpx.AsyncClient], name: str = "Acme Corp"
) -> Team:
    org = await register_and_create_org(client_factory(), name=name)
    manager = await invite_and_join(org, "MANAGER", client_factory(), full_name="Maya Manager")
    employee = await invite_and_join(org, "EMPLOYEE", client_factory(), full_name="Ethan Employee")
    return Team(org=org, owner=org.owner, manager=manager, employee=employee)


def purchase_payload(amount: str = "450.00", **overrides: Any) -> dict[str, Any]:
    data = {
        "estimated_amount": amount,
        "currency": "USD",
        "category": "Hardware",
        "business_justification": "Replacement equipment for the design team, current units are failing.",
        "vendor_name": "Nimbus Tech Ltd",
        "items": [{"description": "Office chair", "quantity": 3, "unit_price": "150.00"}],
    }
    data.update(overrides)
    return {
        "request_type": "PURCHASE",
        "title": "Office chairs for the design team",
        "description": "Three ergonomic chairs.",
        "priority": "NORMAL",
        "data": data,
    }


async def create_purchase(
    actor: Actor,
    *,
    amount: str = "450.00",
    with_quotation: bool = False,
    quotation_lines: list[str] | None = None,
    submit: bool = True,
    **overrides: Any,
) -> dict[str, Any]:
    document_ids: list[str] = []
    if with_quotation:
        uploaded = await upload(
            actor.client, actor.token, data=make_pdf(quotation_lines or QUOTATION_LINES)
        )
        assert uploaded.status_code == 201, uploaded.text
        document_ids.append(uploaded.json()["id"])
    payload = {
        **purchase_payload(amount, **overrides),
        "document_ids": document_ids,
        "submit": submit,
    }
    response = await actor.client.post(f"{API}/operations", json=payload, headers=auth(actor.token))
    assert response.status_code == 201, response.text
    return response.json()


async def get_request(actor: Actor, request_id: str) -> dict[str, Any]:
    response = await actor.client.get(f"{API}/operations/{request_id}", headers=auth(actor.token))
    assert response.status_code == 200, response.text
    return response.json()


async def pending_approvals(actor: Actor, request_id: str) -> list[dict[str, Any]]:
    response = await actor.client.get(
        f"{API}/approvals",
        params={"request_id": request_id, "status": "PENDING"},
        headers=auth(actor.token),
    )
    assert response.status_code == 200, response.text
    return response.json()["items"]


async def approve(actor: Actor, approval_id: str, comment: str | None = None) -> httpx.Response:
    return await actor.client.post(
        f"{API}/approvals/{approval_id}/approve",
        json={"comment": comment} if comment else None,
        headers=auth(actor.token),
    )


async def timeline(actor: Actor, request_id: str) -> list[dict[str, Any]]:
    response = await actor.client.get(
        f"{API}/operations/{request_id}/timeline", headers=auth(actor.token)
    )
    assert response.status_code == 200, response.text
    return response.json()["entries"]


# ── Expenses ─────────────────────────────────────────────────────────────────
def expense_payload(amount: str = "184.00", **overrides: Any) -> dict[str, Any]:
    data = {
        "amount": amount,
        "currency": "USD",
        "merchant": "Hartley Bistro",
        "expense_date": "2026-11-03",
        "category": "Meals & entertainment",
        "payment_method": "Corporate card",
        "notes": "Team dinner after the quarterly review.",
    }
    data.update(overrides)
    return {
        "request_type": "EXPENSE",
        "title": "Team dinner, quarterly review",
        "description": "Dinner for four after the Q4 review.",
        "priority": "NORMAL",
        "data": data,
    }


async def create_expense(
    actor: Actor,
    *,
    amount: str = "184.00",
    receipt: bytes | None = None,
    receipt_filename: str = "receipt.pdf",
    receipt_content_type: str = "application/pdf",
    submit: bool = True,
    **overrides: Any,
) -> dict[str, Any]:
    document_ids: list[str] = []
    if receipt is not None:
        uploaded = await upload(
            actor.client,
            actor.token,
            data=receipt,
            filename=receipt_filename,
            content_type=receipt_content_type,
            document_type="EXPENSE_RECEIPT",
        )
        assert uploaded.status_code == 201, uploaded.text
        document_ids.append(uploaded.json()["id"])
    payload = {
        **expense_payload(amount, **overrides),
        "document_ids": document_ids,
        "submit": submit,
    }
    response = await actor.client.post(f"{API}/operations", json=payload, headers=auth(actor.token))
    assert response.status_code == 201, response.text
    return response.json()


# ── Vendors ──────────────────────────────────────────────────────────────────
def vendor_payload(**overrides: Any) -> dict[str, Any]:
    data = {
        "legal_name": "Nimbus Logistics GmbH",
        "trading_name": "Nimbus",
        "registration_number": "HRB-884412",
        "country": "DE",
        "category": "Logistics",
        "contact_name": "Lena Vogt",
        "contact_email": "ops@nimbus-logistics.example.com",
        "payment_terms": "Net 30",
        "services_description": "Freight forwarding and warehousing across the EU.",
    }
    data.update(overrides)
    return {
        "request_type": "VENDOR_ONBOARDING",
        "title": "Onboard Nimbus Logistics as freight partner",
        "description": "Preferred carrier for the Berlin warehouse.",
        "priority": "NORMAL",
        "data": data,
    }


async def create_vendor_request(
    actor: Actor,
    *,
    registration: bytes | None = None,
    submit: bool = True,
    **overrides: Any,
) -> dict[str, Any]:
    document_ids: list[str] = []
    if registration is not None:
        uploaded = await upload(
            actor.client,
            actor.token,
            data=registration,
            filename="registration.pdf",
            document_type="VENDOR_REGISTRATION",
        )
        assert uploaded.status_code == 201, uploaded.text
        document_ids.append(uploaded.json()["id"])
    payload = {**vendor_payload(**overrides), "document_ids": document_ids, "submit": submit}
    response = await actor.client.post(f"{API}/operations", json=payload, headers=auth(actor.token))
    assert response.status_code == 201, response.text
    return response.json()


async def approve_all_pending(team: Team, request_id: str) -> dict[str, Any]:
    """Walk every pending tier with the right actor; returns the final request."""
    for _ in range(4):
        pending = await team.owner.client.get(
            f"{API}/approvals",
            params={"request_id": request_id, "status": "PENDING"},
            headers=auth(team.owner.token),
        )
        items = pending.json()["items"]
        if not items:
            break
        approval = items[0]
        actor = team.owner if approval["required_role"] in ("OWNER", "ADMIN") else team.manager
        response = await approve(actor, approval["id"])
        assert response.status_code == 200, response.text
    return await get_request(team.owner, request_id)


def issue_codes(request: dict[str, Any]) -> list[str]:
    return [issue["code"] for issue in request["validation_result"]["issues"]]

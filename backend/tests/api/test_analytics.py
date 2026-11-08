"""Analytics are computed from real records and scoped to what the caller may see."""

from __future__ import annotations

from decimal import Decimal

from tests.conftest import API
from tests.flows import approve, create_purchase, pending_approvals, setup_team
from tests.helpers import auth


async def _seed(team):  # type: ignore[no-untyped-def]
    completed = await create_purchase(team.employee, amount="450.00", submit=True)
    approval = (await pending_approvals(team.manager, completed["id"]))[0]
    assert (await approve(team.manager, approval["id"])).status_code == 200

    rejected = await create_purchase(team.employee, amount="300.00", submit=True)
    approval = (await pending_approvals(team.manager, rejected["id"]))[0]
    response = await team.manager.client.post(
        f"{API}/approvals/{approval['id']}/reject",
        json={"reason": "Not this quarter"},
        headers=auth(team.manager.token),
    )
    assert response.status_code == 200, response.text

    pending = await create_purchase(team.employee, amount="120.00", submit=True)
    managers_own = await create_purchase(
        team.manager, amount="80.00", submit=True
    )  # routed to the owner
    return completed, rejected, pending, managers_own


async def test_overview_reflects_the_register(client_factory) -> None:  # type: ignore[no-untyped-def]
    team = await setup_team(client_factory)
    await _seed(team)

    overview = await team.manager.client.get(
        f"{API}/analytics/overview", headers=auth(team.manager.token)
    )
    assert overview.status_code == 200, overview.text
    data = overview.json()
    assert data["total_requests"] == 4
    assert data["completed"] == 1
    assert data["rejected"] == 1
    assert data["pending_approval"] == 2
    assert data["failed"] == 0
    assert Decimal(data["total_amount_completed"]) == Decimal("450.00")
    assert data["approval_rate"] == 0.5
    assert data["avg_processing_seconds"] is not None and data["avg_processing_seconds"] >= 0
    assert data["avg_approval_turnaround_seconds"] is not None
    assert {b["key"]: b["count"] for b in data["by_type"]} == {"PURCHASE": 4}
    by_status = {b["key"]: b["count"] for b in data["by_status"]}
    assert by_status == {"COMPLETED": 1, "REJECTED": 1, "PENDING_APPROVAL": 2}

    # Employees without analytics rights see only their own requests.
    own = await team.employee.client.get(
        f"{API}/analytics/overview", headers=auth(team.employee.token)
    )
    assert own.status_code == 200
    assert own.json()["total_requests"] == 3
    assert own.json()["pending_approval"] == 1

    # Filters apply.
    empty = await team.manager.client.get(
        f"{API}/analytics/overview",
        params={"date_from": "2030-01-01"},
        headers=auth(team.manager.token),
    )
    assert empty.json()["total_requests"] == 0
    assert empty.json()["approval_rate"] is None
    expenses_only = await team.manager.client.get(
        f"{API}/analytics/overview",
        params={"request_type": "EXPENSE"},
        headers=auth(team.manager.token),
    )
    assert expenses_only.json()["total_requests"] == 0


async def test_operations_and_approval_breakdowns(client_factory) -> None:  # type: ignore[no-untyped-def]
    team = await setup_team(client_factory)
    await _seed(team)

    operations = await team.owner.client.get(
        f"{API}/analytics/operations", headers=auth(team.owner.token)
    )
    assert operations.status_code == 200, operations.text
    series = operations.json()["series"]
    assert len(series) == 1
    assert series[0]["created"] == 4 and series[0]["completed"] == 1 and series[0]["rejected"] == 1
    assert {c["key"]: c["count"] for c in operations.json()["by_category"]} == {"Hardware": 4}
    assert {p["key"]: p["count"] for p in operations.json()["by_priority"]} == {"NORMAL": 4}
    submitters = {s["key"]: s["count"] for s in operations.json()["top_submitters"]}
    assert submitters == {"Ethan Employee": 3, "Maya Manager": 1}

    approvals = await team.owner.client.get(
        f"{API}/analytics/approvals", headers=auth(team.owner.token)
    )
    assert approvals.status_code == 200, approvals.text
    data = approvals.json()
    assert data["pending"] == 2
    assert data["decided"] == 2
    assert data["approved"] == 1
    assert data["rejected"] == 1
    assert data["info_requested"] == 0
    assert data["avg_turnaround_seconds"] is not None
    assert data["median_turnaround_seconds"] is not None
    assert (
        data["oldest_pending_age_seconds"] is not None and data["oldest_pending_age_seconds"] >= 0
    )
    by_approver = {a["name"]: a for a in data["by_approver"]}
    assert by_approver["Maya Manager"]["decided"] == 2
    assert by_approver["Maya Manager"]["approved"] == 1
    assert by_approver["Maya Manager"]["rejected"] == 1
    # Both open tiers are manager-level; the manager's own request is routed to the owner but keeps its role.
    assert {r["key"]: r["count"] for r in data["pending_by_role"]} == {"MANAGER": 2}

    # Another organisation starts from zero.
    other = await setup_team(client_factory, name="Other Co")
    blank = await other.owner.client.get(
        f"{API}/analytics/overview", headers=auth(other.owner.token)
    )
    assert blank.json()["total_requests"] == 0

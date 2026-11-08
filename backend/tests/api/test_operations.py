"""Operation requests: CRUD, filters, policies, lifecycle commands and tenant isolation."""

from __future__ import annotations

from tests.conftest import API
from tests.fakes import QUOTATION_LINES, make_pdf, upload
from tests.flows import create_purchase, get_request, purchase_payload, setup_team, timeline
from tests.helpers import auth, register_and_create_org


async def test_create_draft_validates_type_specific_data(client_factory) -> None:  # type: ignore[no-untyped-def]
    team = await setup_team(client_factory)
    bad = await team.employee.client.post(
        f"{API}/operations",
        json={"request_type": "PURCHASE", "title": "Chairs", "data": {"estimated_amount": "-5"}},
        headers=auth(team.employee.token),
    )
    assert bad.status_code == 422
    body = bad.json()
    assert body["error"]["code"] == "invalid_request_data"
    assert any(d["loc"][:2] == ["data", "estimated_amount"] for d in body["error"]["details"])

    created = await create_purchase(team.employee, submit=False)
    assert created["status"] == "DRAFT"
    assert created["reference"] == "PR-0001"
    assert created["amount"] == "450.00"
    assert created["currency"] == "USD"
    assert created["category"] == "Hardware"
    assert created["submitted_by"]["id"] == team.employee.user_id
    assert set(created["allowed_actions"]) == {"edit", "submit", "cancel"}

    second = await create_purchase(team.employee, submit=False)
    assert second["reference"] == "PR-0002"


async def test_edit_draft_and_block_edits_after_submission(client_factory) -> None:  # type: ignore[no-untyped-def]
    team = await setup_team(client_factory)
    draft = await create_purchase(team.employee, submit=False)
    edited = await team.employee.client.patch(
        f"{API}/operations/{draft['id']}",
        json={
            "title": "Office chairs (updated)",
            "data": {**purchase_payload()["data"], "estimated_amount": "480.00"},
        },
        headers=auth(team.employee.token),
    )
    assert edited.status_code == 200, edited.text
    assert edited.json()["title"] == "Office chairs (updated)"
    assert edited.json()["amount"] == "480.00"

    # Another employee cannot even see it; a manager can see but not edit.
    other = await team.manager.client.patch(
        f"{API}/operations/{draft['id']}",
        json={"title": "Hijack"},
        headers=auth(team.manager.token),
    )
    assert other.status_code == 403

    submitted = await team.employee.client.post(
        f"{API}/operations/{draft['id']}/submit", headers=auth(team.employee.token)
    )
    assert submitted.status_code == 200, submitted.text
    assert submitted.json()["status"] == "PENDING_APPROVAL"
    locked = await team.employee.client.patch(
        f"{API}/operations/{draft['id']}",
        json={"title": "Too late"},
        headers=auth(team.employee.token),
    )
    assert locked.status_code == 409
    assert locked.json()["error"]["code"] == "request_not_editable"


async def test_list_filters_search_and_visibility(client_factory) -> None:  # type: ignore[no-untyped-def]
    team = await setup_team(client_factory)
    await create_purchase(team.employee, submit=False)
    await create_purchase(team.employee, submit=True)
    await create_purchase(team.manager, submit=False, amount="99.00")

    mine = await team.employee.client.get(f"{API}/operations", headers=auth(team.employee.token))
    assert mine.json()["total"] == 2  # employees only see their own

    everything = await team.manager.client.get(
        f"{API}/operations", headers=auth(team.manager.token)
    )
    assert everything.json()["total"] == 3

    drafts = await team.manager.client.get(
        f"{API}/operations", params={"status": "DRAFT"}, headers=auth(team.manager.token)
    )
    assert drafts.json()["total"] == 2

    only_mine = await team.manager.client.get(
        f"{API}/operations", params={"mine": "true"}, headers=auth(team.manager.token)
    )
    assert only_mine.json()["total"] == 1

    by_reference = await team.manager.client.get(
        f"{API}/operations", params={"search": "pr-0002"}, headers=auth(team.manager.token)
    )
    assert [r["reference"] for r in by_reference.json()["items"]] == ["PR-0002"]

    by_type = await team.manager.client.get(
        f"{API}/operations", params={"request_type": "EXPENSE"}, headers=auth(team.manager.token)
    )
    assert by_type.json()["total"] == 0


async def test_cancel_and_terminal_guards(client_factory) -> None:  # type: ignore[no-untyped-def]
    team = await setup_team(client_factory)
    request = await create_purchase(team.employee, submit=True)
    assert request["status"] == "PENDING_APPROVAL"

    cancelled = await team.employee.client.post(
        f"{API}/operations/{request['id']}/cancel",
        json={"reason": "No longer needed"},
        headers=auth(team.employee.token),
    )
    assert cancelled.status_code == 200, cancelled.text
    assert cancelled.json()["status"] == "CANCELLED"
    assert cancelled.json()["allowed_actions"] == []

    again = await team.employee.client.post(
        f"{API}/operations/{request['id']}/cancel", headers=auth(team.employee.token)
    )
    assert again.status_code == 409
    assert again.json()["error"]["code"] == "request_not_cancellable"

    # The approval that was waiting is cancelled too, and the execution is closed.
    approvals = await team.manager.client.get(
        f"{API}/approvals", params={"request_id": request["id"]}, headers=auth(team.manager.token)
    )
    assert {a["status"] for a in approvals.json()["items"]} == {"CANCELLED"}
    executions = await team.manager.client.get(
        f"{API}/executions", params={"request_id": request["id"]}, headers=auth(team.manager.token)
    )
    assert executions.json()["items"][0]["status"] == "CANCELLED"


async def test_policies_are_editable_by_owners_only(client_factory) -> None:  # type: ignore[no-untyped-def]
    team = await setup_team(client_factory)
    current = await team.employee.client.get(
        f"{API}/organizations/current/policies", headers=auth(team.employee.token)
    )
    assert current.status_code == 200
    assert current.json()["expense"]["max_amount"] == "1000"

    body = current.json()
    body["expense"]["max_amount"] = "250"
    body["purchase"]["approval_tiers"] = [
        {"max_amount": "100", "roles": ["MANAGER"]},
        {"max_amount": None, "roles": ["OWNER"]},
    ]
    denied = await team.manager.client.put(
        f"{API}/organizations/current/policies", json=body, headers=auth(team.manager.token)
    )
    assert denied.status_code == 403

    updated = await team.owner.client.put(
        f"{API}/organizations/current/policies", json=body, headers=auth(team.owner.token)
    )
    assert updated.status_code == 200, updated.text
    assert updated.json()["expense"]["max_amount"] == "250"
    assert updated.json()["purchase"]["approval_tiers"][1]["roles"] == ["OWNER"]

    # Policies drive routing: a 450 purchase now needs the OWNER tier.
    request = await create_purchase(team.employee, submit=True)
    approvals = await team.owner.client.get(
        f"{API}/approvals", params={"request_id": request["id"]}, headers=auth(team.owner.token)
    )
    assert approvals.json()["items"][0]["required_role"] == "OWNER"


async def test_request_information_from_manager_and_resubmit(client_factory, fake_ai) -> None:  # type: ignore[no-untyped-def]
    team = await setup_team(client_factory)
    request = await create_purchase(team.employee, submit=True)

    own = await team.employee.client.post(
        f"{API}/operations/{request['id']}/request-information",
        json={"message": "Can I ask myself?"},
        headers=auth(team.employee.token),
    )
    assert own.status_code == 403

    asked = await team.manager.client.post(
        f"{API}/operations/{request['id']}/request-information",
        json={"message": "Which model exactly, and do we have a quote?"},
        headers=auth(team.manager.token),
    )
    assert asked.status_code == 200, asked.text
    assert asked.json()["status"] == "NEEDS_INFORMATION"
    assert asked.json()["information_request"].startswith("Which model")
    assert "resubmit" not in asked.json()["allowed_actions"]  # actions are computed for the caller
    assert "resubmit" in (await get_request(team.employee, request["id"]))["allowed_actions"]

    # The submitter was notified and the approval was marked as waiting for information.
    inbox = await team.employee.client.get(
        f"{API}/notifications", headers=auth(team.employee.token)
    )
    assert any(n["kind"] == "information_requested" for n in inbox.json()["items"])

    resubmitted = await team.employee.client.post(
        f"{API}/operations/{request['id']}/resubmit",
        json={
            "message": "It is the Aeron model; quote attached next week.",
            "description": "Three Aeron chairs.",
        },
        headers=auth(team.employee.token),
    )
    assert resubmitted.status_code == 200, resubmitted.text
    assert resubmitted.json()["status"] == "PENDING_APPROVAL"
    assert resubmitted.json()["resubmission_count"] == 1
    assert resubmitted.json()["information_request"] is None

    executions = await team.manager.client.get(
        f"{API}/executions", params={"request_id": request["id"]}, headers=auth(team.manager.token)
    )
    statuses = sorted(e["status"] for e in executions.json()["items"])
    assert statuses == ["CANCELLED", "WAITING"]  # the first run was superseded by the resubmission


async def test_timeline_merges_audit_steps_documents_and_approvals(client_factory) -> None:  # type: ignore[no-untyped-def]
    team = await setup_team(client_factory)
    request = await create_purchase(
        team.employee, amount="2400.00", with_quotation=True, submit=True
    )
    assert request["status"] == "PENDING_APPROVAL"
    entries = await timeline(team.manager, request["id"])
    kinds = {e["kind"] for e in entries}
    assert kinds == {"audit", "document", "step", "approval"}
    titles = [e["title"] for e in entries]
    assert any(t == "Workflow step: process documents" for t in titles)
    assert any(t == "Workflow step: validate" for t in titles)
    assert any(t.startswith("Approval created") for t in titles)
    assert any(e["detail"] == "request.submitted" for e in entries)
    assert all(entries[i]["at"] <= entries[i + 1]["at"] for i in range(len(entries) - 1))


async def test_attach_documents_to_a_draft_then_submit(client_factory) -> None:  # type: ignore[no-untyped-def]
    team = await setup_team(client_factory)
    draft = await create_purchase(team.employee, amount="2400.00", submit=False)
    uploaded = await upload(
        team.employee.client,
        team.employee.token,
        data=make_pdf(QUOTATION_LINES),
        request_id=draft["id"],
    )
    assert uploaded.status_code == 201, uploaded.text
    assert uploaded.json()["request_id"] == draft["id"]

    # A manager cannot attach to someone else's draft.
    denied = await upload(
        team.manager.client, team.manager.token, data=make_pdf(["x"]), request_id=draft["id"]
    )
    assert denied.status_code == 403

    submitted = await team.employee.client.post(
        f"{API}/operations/{draft['id']}/submit", headers=auth(team.employee.token)
    )
    assert submitted.status_code == 200, submitted.text
    assert submitted.json()["status"] == "PENDING_APPROVAL"
    detail = await get_request(team.employee, draft["id"])
    assert detail["ai_summary"]
    assert detail["validation_result"]["valid"] is True
    assert detail["validation_result"]["computed"]["quotation_total"] == "7200.00"


async def test_cross_organization_isolation(client_factory) -> None:  # type: ignore[no-untyped-def]
    team = await setup_team(client_factory)
    request = await create_purchase(team.employee, submit=True)
    other = await register_and_create_org(client_factory(), name="Other Co")
    for path in (f"/operations/{request['id']}", f"/operations/{request['id']}/timeline"):
        response = await other.owner.client.get(f"{API}{path}", headers=auth(other.owner.token))
        assert response.status_code == 404, path
    cancel = await other.owner.client.post(
        f"{API}/operations/{request['id']}/cancel", headers=auth(other.owner.token)
    )
    assert cancel.status_code == 404
    assert (
        await other.owner.client.get(f"{API}/operations", headers=auth(other.owner.token))
    ).json()["total"] == 0
    assert (
        await other.owner.client.get(f"{API}/approvals", headers=auth(other.owner.token))
    ).json()["total"] == 0

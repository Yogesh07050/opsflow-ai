"""The purchase workflow end to end: documents → AI → rules → approvals → record → completion."""

from __future__ import annotations

import uuid

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.ai.exceptions import AIProviderError
from app.modules.notifications.models import Notification
from app.modules.purchases.models import PurchaseRecord
from app.modules.workflows.engine import WorkflowEngine
from tests.conftest import API
from tests.fakes import QUOTATION_LINES, make_pdf, upload
from tests.flows import (
    approve,
    create_purchase,
    get_request,
    pending_approvals,
    setup_team,
    timeline,
)
from tests.helpers import auth


async def test_single_tier_purchase_is_approved_recorded_and_completed(
    client_factory, fake_ai, db_session: AsyncSession
) -> None:  # type: ignore[no-untyped-def]
    team = await setup_team(client_factory)
    request = await create_purchase(team.employee, amount="450.00", submit=True)
    assert request["status"] == "PENDING_APPROVAL"
    assert request["ai_summary"]
    assert request["ai_classification"]["request_type"] == "PURCHASE"
    assert request["validation_result"]["valid"] is True
    assert request["validation_result"]["approval_roles"] == ["MANAGER"]

    approvals = await pending_approvals(team.manager, request["id"])
    assert len(approvals) == 1
    approval = approvals[0]
    assert approval["required_role"] == "MANAGER"
    assert approval["assigned_to"]["id"] == team.manager.user_id
    assert approval["can_decide"] is True

    # The manager was notified in-app (e-mail skipped: no relay in tests).
    inbox = await team.manager.client.get(f"{API}/notifications", headers=auth(team.manager.token))
    assert inbox.json()["items"][0]["kind"] == "approval_requested"
    assert inbox.json()["items"][0]["email_status"] == "skipped"

    decided = await approve(team.manager, approval["id"], "Looks good")
    assert decided.status_code == 200, decided.text
    assert decided.json()["status"] == "APPROVED"
    assert decided.json()["decided_by"]["id"] == team.manager.user_id

    final = await get_request(team.employee, request["id"])
    assert final["status"] == "COMPLETED"
    assert final["completed_at"] is not None
    assert final["allowed_actions"] == []

    purchases = await team.owner.client.get(f"{API}/purchases", headers=auth(team.owner.token))
    assert purchases.json()["total"] == 1
    record = purchases.json()["items"][0]
    assert record["reference"] == "PO-0001"
    assert record["amount"] == "450.00"
    assert record["status"] == "APPROVED"  # never "paid": ordering/payment happen outside OpsFlow
    assert record["approvals"][0]["name"] == "Maya Manager"

    # The submitter can see their own record; the employee endpoint is scoped.
    mine = await team.employee.client.get(f"{API}/purchases", headers=auth(team.employee.token))
    assert mine.json()["total"] == 1

    executions = await team.owner.client.get(
        f"{API}/executions", params={"request_id": request["id"]}, headers=auth(team.owner.token)
    )
    execution = executions.json()["items"][0]
    assert execution["status"] == "COMPLETED" and execution["outcome"] == "completed"
    detail = await team.owner.client.get(
        f"{API}/executions/{execution['id']}", headers=auth(team.owner.token)
    )
    steps = detail.json()["steps"]
    assert [s["name"] for s in steps] == [
        "process_documents",
        "ai_enrich",
        "validate",
        "approval",
        "create_purchase_record",
        "notify",
        "finalize",
    ]
    assert all(s["status"] == "COMPLETED" for s in steps)
    assert steps[4]["output_ref"]["reference"] == "PO-0001"

    # Every action is in the audit timeline.
    events = {
        e["detail"] for e in await timeline(team.owner, request["id"]) if e["kind"] == "audit"
    }
    assert {
        "request.created",
        "request.submitted",
        "workflow.started",
        "request.validation_passed",
        "approval.requested",
        "approval.granted",
        "purchase.record_created",
        "request.completed",
        "workflow.completed",
    } <= events

    completed_notifications = await team.employee.client.get(
        f"{API}/notifications", headers=auth(team.employee.token)
    )
    kinds = [n["kind"] for n in completed_notifications.json()["items"]]
    assert "request_completed" in kinds and "request_status_changed" in kinds

    # Idempotency: running the finished execution again changes nothing.
    await WorkflowEngine(db_session).run(uuid.UUID(execution["id"]))
    records = (
        await db_session.execute(select(func.count()).select_from(PurchaseRecord))
    ).scalar_one()
    notes = (await db_session.execute(select(func.count()).select_from(Notification))).scalar_one()
    await WorkflowEngine(db_session).run(uuid.UUID(execution["id"]))
    assert (
        (await db_session.execute(select(func.count()).select_from(PurchaseRecord))).scalar_one()
        == records
        == 1
    )
    assert (
        await db_session.execute(select(func.count()).select_from(Notification))
    ).scalar_one() == notes


async def test_large_purchase_needs_manager_then_owner(client_factory) -> None:  # type: ignore[no-untyped-def]
    team = await setup_team(client_factory)
    request = await create_purchase(
        team.employee, amount="7200.00", with_quotation=True, submit=True
    )
    assert request["status"] == "PENDING_APPROVAL"
    assert request["validation_result"]["approval_roles"] == ["MANAGER", "OWNER"]
    assert request["validation_result"]["computed"]["approval_tier"] == "Above 5,000"

    first = (await pending_approvals(team.manager, request["id"]))[0]
    assert first["sequence"] == 1 and first["required_role"] == "MANAGER"

    # The owner cannot jump the queue on the manager tier? Admin/owner override is allowed by policy,
    # but the owner tier must still happen afterwards; here the manager decides tier 1.
    assert (await approve(team.manager, first["id"])).status_code == 200
    assert (await get_request(team.employee, request["id"]))["status"] == "PENDING_APPROVAL"

    second = (await pending_approvals(team.owner, request["id"]))[0]
    assert second["sequence"] == 2 and second["required_role"] == "OWNER"
    assert second["assigned_to"]["id"] == team.owner.user_id
    # The manager is not eligible for the owner tier.
    assert (await approve(team.manager, second["id"])).status_code == 403

    assert (await approve(team.owner, second["id"])).status_code == 200
    final = await get_request(team.employee, request["id"])
    assert final["status"] == "COMPLETED"
    record = (
        await team.owner.client.get(f"{API}/purchases", headers=auth(team.owner.token))
    ).json()["items"][0]
    assert [a["role"] for a in record["approvals"]] == ["MANAGER", "OWNER"]


async def test_rejection_ends_the_request_without_a_record(client_factory) -> None:  # type: ignore[no-untyped-def]
    team = await setup_team(client_factory)
    request = await create_purchase(team.employee, submit=True)
    approval = (await pending_approvals(team.manager, request["id"]))[0]

    missing_reason = await team.manager.client.post(
        f"{API}/approvals/{approval['id']}/reject",
        json={"reason": ""},
        headers=auth(team.manager.token),
    )
    assert missing_reason.status_code == 422

    rejected = await team.manager.client.post(
        f"{API}/approvals/{approval['id']}/reject",
        json={"reason": "Budget frozen this quarter"},
        headers=auth(team.manager.token),
    )
    assert rejected.status_code == 200, rejected.text
    assert rejected.json()["status"] == "REJECTED"
    assert rejected.json()["decision_reason"] == "Budget frozen this quarter"

    final = await get_request(team.employee, request["id"])
    assert final["status"] == "REJECTED"
    assert (await team.owner.client.get(f"{API}/purchases", headers=auth(team.owner.token))).json()[
        "total"
    ] == 0
    executions = await team.owner.client.get(
        f"{API}/executions", params={"request_id": request["id"]}, headers=auth(team.owner.token)
    )
    assert executions.json()["items"][0]["outcome"] == "rejected"
    inbox = await team.employee.client.get(
        f"{API}/notifications", headers=auth(team.employee.token)
    )
    assert any(
        n["kind"] == "request_rejected" and "Budget frozen" in n["body"]
        for n in inbox.json()["items"]
    )


async def test_information_request_from_the_approval_and_resubmission(client_factory) -> None:  # type: ignore[no-untyped-def]
    team = await setup_team(client_factory)
    request = await create_purchase(team.employee, submit=True)
    approval = (await pending_approvals(team.manager, request["id"]))[0]

    asked = await team.manager.client.post(
        f"{API}/approvals/{approval['id']}/request-information",
        json={"message": "Please attach the supplier quote."},
        headers=auth(team.manager.token),
    )
    assert asked.status_code == 200, asked.text
    assert asked.json()["status"] == "INFO_REQUESTED"
    assert (await get_request(team.employee, request["id"]))["status"] == "NEEDS_INFORMATION"

    # The old approval cannot be decided any more.
    assert (await approve(team.manager, approval["id"])).status_code == 409

    uploaded = await upload(
        team.employee.client,
        team.employee.token,
        data=make_pdf(QUOTATION_LINES),
        request_id=request["id"],
    )
    assert uploaded.status_code == 201
    resubmitted = await team.employee.client.post(
        f"{API}/operations/{request['id']}/resubmit",
        json={"message": "Quote attached."},
        headers=auth(team.employee.token),
    )
    assert resubmitted.status_code == 200, resubmitted.text
    assert resubmitted.json()["status"] == "PENDING_APPROVAL"

    fresh = (await pending_approvals(team.manager, request["id"]))[0]
    assert fresh["id"] != approval["id"]
    assert (await approve(team.manager, fresh["id"])).status_code == 200
    assert (await get_request(team.employee, request["id"]))["status"] == "COMPLETED"


async def test_invalid_approval_attempts(client_factory) -> None:  # type: ignore[no-untyped-def]
    team = await setup_team(client_factory)
    request = await create_purchase(team.employee, submit=True)
    approval = (await pending_approvals(team.manager, request["id"]))[0]

    # Employees cannot decide at all.
    employee = await approve(team.employee, approval["id"])
    assert employee.status_code == 403
    assert employee.json()["error"]["code"] == "insufficient_permissions"

    # A manager cannot approve their own request even when they are the only manager.
    own = await create_purchase(team.manager, submit=True)
    own_approval = (await pending_approvals(team.owner, own["id"]))[0]
    assert own_approval["assigned_to"]["id"] == team.owner.user_id  # routed past the submitter
    self_approve = await approve(team.manager, own_approval["id"])
    assert self_approve.status_code == 403
    assert self_approve.json()["error"]["code"] == "own_request"

    # Deciding twice is refused.
    assert (await approve(team.manager, approval["id"])).status_code == 200
    second = await approve(team.manager, approval["id"])
    assert second.status_code == 409
    assert second.json()["error"]["code"] == "approval_resolved"

    # Another organisation cannot see or decide it.
    other = await setup_team(client_factory, name="Other Co")
    assert (await approve(other.manager, approval["id"])).status_code == 404


async def test_validation_failure_sends_the_request_back_with_an_explanation(
    client_factory, fake_ai
) -> None:  # type: ignore[no-untyped-def]
    team = await setup_team(client_factory)
    request = await create_purchase(
        team.employee, amount="2400.00", submit=True
    )  # no quotation above 1,000
    assert request["status"] == "NEEDS_INFORMATION"
    codes = [i["code"] for i in request["validation_result"]["issues"]]
    assert "quotation_required" in codes
    assert request["information_request"].startswith("Some policy requirements are not met yet.")
    assert "Attach the missing document" in request["information_request"]
    assert fake_ai.calls_for("ValidationExplanation")

    executions = await team.owner.client.get(
        f"{API}/executions", params={"request_id": request["id"]}, headers=auth(team.owner.token)
    )
    assert executions.json()["items"][0]["status"] == "WAITING"

    uploaded = await upload(
        team.employee.client,
        team.employee.token,
        data=make_pdf(QUOTATION_LINES),
        request_id=request["id"],
    )
    assert uploaded.status_code == 201
    resubmitted = await team.employee.client.post(
        f"{API}/operations/{request['id']}/resubmit", json={}, headers=auth(team.employee.token)
    )
    assert resubmitted.status_code == 200, resubmitted.text
    assert resubmitted.json()["status"] == "PENDING_APPROVAL"
    assert resubmitted.json()["validation_result"]["valid"] is True


async def test_ai_provider_failure_fails_the_workflow_and_retry_recovers(
    client_factory, fake_ai
) -> None:  # type: ignore[no-untyped-def]
    team = await setup_team(client_factory)
    fake_ai.fail_with = AIProviderError(
        "groq returned HTTP 503: overloaded", upstream_status=503, retryable=True
    )
    fake_ai.fail_schemas = {"RequestSummary"}

    request = await create_purchase(team.employee, submit=True)
    assert request["status"] == "FAILED"
    assert "ai_provider_error" in request["failure_reason"]
    assert "retry" not in request["allowed_actions"]  # employees cannot retry

    executions = await team.owner.client.get(
        f"{API}/executions", params={"request_id": request["id"]}, headers=auth(team.owner.token)
    )
    execution = executions.json()["items"][0]
    assert execution["status"] == "FAILED"
    detail = (
        await team.owner.client.get(
            f"{API}/executions/{execution['id']}", headers=auth(team.owner.token)
        )
    ).json()
    failed_step = next(s for s in detail["steps"] if s["status"] == "FAILED")
    assert failed_step["name"] == "ai_enrich"
    assert detail["steps"][0]["status"] == "COMPLETED"  # documents step finished before the failure

    admins = await team.owner.client.get(f"{API}/notifications", headers=auth(team.owner.token))
    assert any(n["kind"] == "request_failed" for n in admins.json()["items"])

    forbidden = await team.manager.client.post(
        f"{API}/executions/{execution['id']}/retry", headers=auth(team.manager.token)
    )
    assert forbidden.status_code == 403

    fake_ai.fail_with = None
    retried = await team.owner.client.post(
        f"{API}/executions/{execution['id']}/retry", headers=auth(team.owner.token)
    )
    assert retried.status_code == 200, retried.text
    assert retried.json()["status"] == "WAITING"
    assert retried.json()["retry_count"] == 1
    steps = {s["name"]: s for s in retried.json()["steps"]}
    assert steps["ai_enrich"]["status"] == "COMPLETED" and steps["ai_enrich"]["retry_count"] == 1
    assert steps["process_documents"]["status"] == "COMPLETED"  # not re-run
    recovered = await get_request(team.employee, request["id"])
    assert recovered["status"] == "PENDING_APPROVAL"
    assert recovered["failure_reason"] is None

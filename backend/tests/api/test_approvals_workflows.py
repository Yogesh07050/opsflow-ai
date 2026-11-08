"""Approval inbox semantics and workflow template / execution endpoints."""

from __future__ import annotations

import uuid

from tests.conftest import API
from tests.flows import approve, create_purchase, get_request, pending_approvals, setup_team
from tests.helpers import auth, invite_and_join


async def test_inbox_visibility_assignment_and_counts(client_factory) -> None:  # type: ignore[no-untyped-def]
    team = await setup_team(client_factory)
    second_manager = await invite_and_join(
        team.org, "MANAGER", client_factory(), full_name="Marcus Manager"
    )
    first = await create_purchase(team.employee, submit=True)
    second = await create_purchase(team.employee, amount="300.00", submit=True)

    # Work is balanced across eligible managers: each has one open approval.
    assigned = set()
    for request in (first, second):
        approvals = await team.owner.client.get(
            f"{API}/approvals", params={"request_id": request["id"]}, headers=auth(team.owner.token)
        )
        assigned.add(approvals.json()["items"][0]["assigned_to"]["id"])
    assert assigned == {team.manager.user_id, second_manager.user_id}

    # Each manager sees exactly their own assignment in the "mine" inbox...
    for manager in (team.manager, second_manager):
        mine = await manager.client.get(
            f"{API}/approvals",
            params={"mine": "true", "status": "PENDING"},
            headers=auth(manager.token),
        )
        assert mine.json()["total"] == 1
        assert mine.json()["items"][0]["assigned_to"]["id"] == manager.user_id
        assert mine.json()["items"][0]["can_decide"] is True
        count = await manager.client.get(
            f"{API}/approvals/pending-count", headers=auth(manager.token)
        )
        assert count.json() == {"pending": 1}

    # ...the owner sees everything, the submitter sees theirs but cannot decide.
    everything = await team.owner.client.get(f"{API}/approvals", headers=auth(team.owner.token))
    assert everything.json()["total"] == 2
    assert all(a["can_decide"] for a in everything.json()["items"])  # owners may override
    own = await team.employee.client.get(f"{API}/approvals", headers=auth(team.employee.token))
    assert own.json()["total"] == 2
    assert not any(a["can_decide"] for a in own.json()["items"])
    assert (
        await team.employee.client.get(
            f"{API}/approvals/pending-count", headers=auth(team.employee.token)
        )
    ).json() == {"pending": 0}

    # Another employee cannot see them at all.
    outsider = await invite_and_join(team.org, "EMPLOYEE", client_factory())
    assert (await outsider.client.get(f"{API}/approvals", headers=auth(outsider.token))).json()[
        "total"
    ] == 0
    approval_id = everything.json()["items"][0]["id"]
    assert (
        await outsider.client.get(f"{API}/approvals/{approval_id}", headers=auth(outsider.token))
    ).status_code == 404


async def test_owner_override_comments_and_history(client_factory) -> None:  # type: ignore[no-untyped-def]
    team = await setup_team(client_factory)
    request = await create_purchase(team.employee, submit=True)
    approval = (await pending_approvals(team.manager, request["id"]))[0]
    assert approval["required_role"] == "MANAGER"
    assert approval["assigned_to"]["id"] == team.manager.user_id

    # The submitter may comment on their own approval; a different employee may not find it.
    comment = await team.employee.client.post(
        f"{API}/approvals/{approval['id']}/comments",
        json={"comment": "Happy to answer questions."},
        headers=auth(team.employee.token),
    )
    assert comment.status_code == 200, comment.text
    assert comment.json()["history"][-1]["action"] == "COMMENTED"
    assert comment.json()["history"][-1]["actor"]["id"] == team.employee.user_id

    # The owner can decide a manager-tier approval that is assigned to someone else.
    decided = await approve(team.owner, approval["id"], "Approving on Maya's behalf")
    assert decided.status_code == 200, decided.text
    assert decided.json()["status"] == "APPROVED"
    assert decided.json()["decided_by"]["id"] == team.owner.user_id
    actions = [h["action"] for h in decided.json()["history"]]
    assert actions == ["CREATED", "COMMENTED", "APPROVED"]
    assert (await get_request(team.employee, request["id"]))["status"] == "COMPLETED"

    # Decided approvals leave the pending inbox but stay in the list.
    assert await pending_approvals(team.manager, request["id"]) == []
    approved = await team.manager.client.get(
        f"{API}/approvals", params={"status": "APPROVED"}, headers=auth(team.manager.token)
    )
    assert approved.json()["total"] == 1


async def test_approval_requires_reason_and_valid_lengths(client_factory) -> None:  # type: ignore[no-untyped-def]
    team = await setup_team(client_factory)
    request = await create_purchase(team.employee, submit=True)
    approval = (await pending_approvals(team.manager, request["id"]))[0]
    short = await team.manager.client.post(
        f"{API}/approvals/{approval['id']}/request-information",
        json={"message": "why"},
        headers=auth(team.manager.token),
    )
    assert short.status_code == 422
    unknown = await approve(team.manager, str(uuid.uuid4()))
    assert unknown.status_code == 404


async def test_workflow_templates_are_visible_to_managers_and_managed_by_admins(
    client_factory,
) -> None:  # type: ignore[no-untyped-def]
    team = await setup_team(client_factory)
    denied = await team.employee.client.get(f"{API}/workflows", headers=auth(team.employee.token))
    assert denied.status_code == 403

    listed = await team.manager.client.get(f"{API}/workflows", headers=auth(team.manager.token))
    assert listed.status_code == 200, listed.text
    keys = sorted(d["key"] for d in listed.json())
    assert keys == ["expense-standard", "purchase-standard", "vendor-onboarding-standard"]
    purchase = next(d for d in listed.json() if d["key"] == "purchase-standard")
    assert purchase["is_active"] is True
    assert [s["name"] for s in purchase["steps"]] == [
        "process_documents",
        "ai_enrich",
        "validate",
        "approval",
        "create_purchase_record",
        "notify",
        "finalize",
    ]

    rename = await team.manager.client.patch(
        f"{API}/workflows/{purchase['id']}", json={"name": "Nope"}, headers=auth(team.manager.token)
    )
    assert rename.status_code == 403
    renamed = await team.owner.client.patch(
        f"{API}/workflows/{purchase['id']}",
        json={"name": "Purchase approval (standard)", "description": "Default purchase flow."},
        headers=auth(team.owner.token),
    )
    assert renamed.status_code == 200, renamed.text
    assert renamed.json()["name"] == "Purchase approval (standard)"

    # The only active template for a request type cannot be switched off.
    disabled = await team.owner.client.patch(
        f"{API}/workflows/{purchase['id']}",
        json={"is_active": False},
        headers=auth(team.owner.token),
    )
    assert disabled.status_code == 409
    assert disabled.json()["error"]["code"] == "last_active_workflow"

    detail = await team.owner.client.get(
        f"{API}/workflows/{purchase['id']}", headers=auth(team.owner.token)
    )
    assert detail.json()["is_active"] is True


async def test_execution_visibility_and_retry_guards(client_factory) -> None:  # type: ignore[no-untyped-def]
    team = await setup_team(client_factory)
    own = await create_purchase(team.employee, submit=True)
    other = await create_purchase(team.manager, submit=True)

    # Employees only see executions of their own requests, managers see all.
    mine = await team.employee.client.get(f"{API}/executions", headers=auth(team.employee.token))
    assert [e["request"]["id"] for e in mine.json()["items"]] == [own["id"]]
    everything = await team.manager.client.get(
        f"{API}/executions", headers=auth(team.manager.token)
    )
    assert {e["request"]["id"] for e in everything.json()["items"]} == {own["id"], other["id"]}
    waiting = everything.json()["items"][0]
    assert waiting["status"] == "WAITING"
    assert waiting["definition"]["key"] == "purchase-standard"

    other_execution = next(
        e for e in everything.json()["items"] if e["request"]["id"] == other["id"]
    )
    hidden = await team.employee.client.get(
        f"{API}/executions/{other_execution['id']}", headers=auth(team.employee.token)
    )
    assert hidden.status_code == 404

    detail = await team.manager.client.get(
        f"{API}/executions/{waiting['id']}", headers=auth(team.manager.token)
    )
    assert detail.status_code == 200
    statuses = {s["name"]: s["status"] for s in detail.json()["steps"]}
    assert statuses["approval"] == "WAITING"
    assert statuses["finalize"] == "PENDING"
    assert detail.json()["context"]["approval_roles"] == ["MANAGER"]

    # Retrying a non-failed execution is refused; managers may not retry at all.
    forbidden = await team.manager.client.post(
        f"{API}/executions/{waiting['id']}/retry", headers=auth(team.manager.token)
    )
    assert forbidden.status_code == 403
    not_failed = await team.owner.client.post(
        f"{API}/executions/{waiting['id']}/retry", headers=auth(team.owner.token)
    )
    assert not_failed.status_code == 409

    # Other organisations see nothing.
    stranger = await setup_team(client_factory, name="Stranger Inc")
    assert (
        await stranger.owner.client.get(
            f"{API}/executions/{waiting['id']}", headers=auth(stranger.owner.token)
        )
    ).status_code == 404
    assert (
        await stranger.owner.client.get(f"{API}/executions", headers=auth(stranger.owner.token))
    ).json()["total"] == 0

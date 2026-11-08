"""Expense claims and vendor onboarding: OCR receipts, policy rules, duplicates, registers."""

from __future__ import annotations

from tests.conftest import API
from tests.fakes import RECEIPT_LINES, REGISTRATION_LINES, make_pdf, make_png, upload
from tests.flows import (
    approve,
    approve_all_pending,
    create_expense,
    create_vendor_request,
    get_request,
    issue_codes,
    pending_approvals,
    setup_team,
)
from tests.helpers import auth

# ── Expenses ─────────────────────────────────────────────────────────────────


async def test_expense_with_scanned_receipt_is_ocrd_validated_and_recorded(client_factory) -> None:  # type: ignore[no-untyped-def]
    team = await setup_team(client_factory)
    request = await create_expense(
        team.employee,
        receipt=make_png(RECEIPT_LINES),
        receipt_filename="receipt.png",
        receipt_content_type="image/png",
    )
    assert request["status"] == "PENDING_APPROVAL", request["validation_result"]
    assert request["reference"] == "EX-0001"
    assert request["validation_result"]["valid"] is True
    assert request["validation_result"]["approval_roles"] == ["MANAGER"]
    assert request["validation_result"]["computed"]["receipt_total"] == "184.00"

    documents = await team.employee.client.get(
        f"{API}/documents", params={"request_id": request["id"]}, headers=auth(team.employee.token)
    )
    receipt = documents.json()["items"][0]
    assert receipt["processing_status"] == "completed"
    assert receipt["detected_document_type"] == "EXPENSE_RECEIPT"
    assert receipt["analysis"]["classification"]["document_type"] == "EXPENSE_RECEIPT"
    text = await team.employee.client.get(
        f"{API}/documents/{receipt['id']}/text", headers=auth(team.employee.token)
    )
    assert text.json()["extraction_method"] == "tesseract"
    assert "Hartley" in text.json()["extracted_text"]

    approval = (await pending_approvals(team.manager, request["id"]))[0]
    assert (await approve(team.manager, approval["id"])).status_code == 200
    final = await get_request(team.employee, request["id"])
    assert final["status"] == "COMPLETED"

    expenses = await team.owner.client.get(f"{API}/expenses", headers=auth(team.owner.token))
    assert expenses.json()["total"] == 1
    expense = expenses.json()["items"][0]
    assert expense["reference"] == "EX-0001"
    assert expense["amount"] == "184.00"
    assert expense["merchant"] == "Hartley Bistro"
    assert expense["status"] == "RECORDED"
    assert expense["receipt_document_id"] == receipt["id"]
    assert expense["employee_user_id"] == team.employee.user_id
    assert expense["approved_by_user_id"] == team.manager.user_id

    totals = await team.owner.client.get(f"{API}/expenses/totals", headers=auth(team.owner.token))
    assert totals.json() == {"RECORDED": {"count": 1, "amount": "184.00"}}

    # Finance (owner/admin) hears about it; the employee sees the completion.
    finance = await team.owner.client.get(f"{API}/notifications", headers=auth(team.owner.token))
    assert any(n["kind"] == "expense_recorded" for n in finance.json()["items"])
    employee = await team.employee.client.get(
        f"{API}/notifications", headers=auth(team.employee.token)
    )
    assert any(n["kind"] == "request_completed" for n in employee.json()["items"])

    # Reimbursement is recorded manually by someone who manages requests; never by the system.
    denied = await team.employee.client.post(
        f"{API}/expenses/{expense['id']}/reimbursed", headers=auth(team.employee.token)
    )
    assert denied.status_code == 403
    denied = await team.manager.client.post(
        f"{API}/expenses/{expense['id']}/reimbursed", headers=auth(team.manager.token)
    )
    assert denied.status_code == 403
    marked = await team.owner.client.post(
        f"{API}/expenses/{expense['id']}/reimbursed", headers=auth(team.owner.token)
    )
    assert marked.status_code == 200, marked.text
    assert marked.json()["status"] == "REIMBURSED"
    assert marked.json()["reimbursed_at"] is not None
    again = await team.owner.client.post(
        f"{API}/expenses/{expense['id']}/reimbursed", headers=auth(team.owner.token)
    )
    assert again.status_code == 409
    assert again.json()["error"]["code"] == "already_reimbursed"

    # Employees see their own expenses only.
    mine = await team.employee.client.get(f"{API}/expenses", headers=auth(team.employee.token))
    assert mine.json()["total"] == 1
    other_employee_totals = await team.manager.client.get(
        f"{API}/expenses/totals", headers=auth(team.manager.token)
    )
    assert other_employee_totals.json()["REIMBURSED"]["count"] == 1  # managers see the register


async def test_expense_policy_rules_block_submission(client_factory) -> None:  # type: ignore[no-untyped-def]
    team = await setup_team(client_factory)

    over_limit = await create_expense(
        team.employee,
        amount="1500.00",
        receipt=make_pdf([*RECEIPT_LINES[:4], "Total 1,500.00 USD"]),
    )
    assert over_limit["status"] == "NEEDS_INFORMATION"
    assert "expense_over_limit" in issue_codes(over_limit)
    assert over_limit["information_request"]

    no_receipt = await create_expense(team.employee, amount="60.00", merchant="Metro Taxi")
    assert no_receipt["status"] == "NEEDS_INFORMATION"
    assert issue_codes(no_receipt) == ["receipt_required"]

    small = await create_expense(
        team.employee, amount="18.50", merchant="Metro Taxi", expense_date="2026-11-06"
    )
    assert small["status"] == "PENDING_APPROVAL"  # below the receipt threshold

    future = await create_expense(
        team.employee, amount="12.00", merchant="Future Cafe", expense_date="2027-01-01"
    )
    assert "expense_date_in_future" in issue_codes(future)

    stale = await create_expense(
        team.employee, amount="12.00", merchant="Old Cafe", expense_date="2026-01-01"
    )
    assert "expense_too_old" in issue_codes(stale)

    # Mismatching receipt amounts are flagged but left to the approver (warning).
    mismatch = await create_expense(team.employee, amount="150.00", receipt=make_pdf(RECEIPT_LINES))
    assert mismatch["status"] == "PENDING_APPROVAL"
    issues = {i["code"]: i for i in mismatch["validation_result"]["issues"]}
    assert issues["receipt_amount_mismatch"]["severity"] == "warning"
    assert mismatch["validation_result"]["valid"] is True


async def test_duplicate_receipts_and_duplicate_claims_are_detected(client_factory) -> None:  # type: ignore[no-untyped-def]
    team = await setup_team(client_factory)
    receipt = make_pdf(RECEIPT_LINES)
    first = await create_expense(team.employee, receipt=receipt)
    assert first["status"] == "PENDING_APPROVAL"

    # Same file, same merchant/amount/date again → blocked with both signals.
    second = await create_expense(team.employee, receipt=receipt)
    assert second["status"] == "NEEDS_INFORMATION"
    codes = issue_codes(second)
    assert "duplicate_receipt" in codes
    assert "duplicate_expense_suspected" in codes
    assert second["validation_result"]["computed"]["duplicate_expense_references"] == [
        first["reference"]
    ]
    assert second["validation_result"]["computed"]["duplicate_receipt_request_ids"] == [first["id"]]

    # Another employee submitting the same merchant/amount within the window is also flagged.
    manager_claim = await create_expense(team.manager, receipt=make_pdf([*RECEIPT_LINES, "copy 2"]))
    assert "duplicate_expense_suspected" in issue_codes(manager_claim)

    # A different amount from the same merchant is fine.
    different = await create_expense(
        team.employee, amount="92.00", receipt=make_pdf([*RECEIPT_LINES[:4], "Total 92.00 USD"])
    )
    assert different["status"] == "PENDING_APPROVAL"


# ── Vendors ──────────────────────────────────────────────────────────────────


async def test_vendor_onboarding_requires_registration_then_creates_the_vendor(
    client_factory,
) -> None:  # type: ignore[no-untyped-def]
    team = await setup_team(client_factory)
    request = await create_vendor_request(team.employee)
    assert request["reference"] == "VO-0001"
    assert request["status"] == "NEEDS_INFORMATION"
    assert issue_codes(request) == ["missing_document"]
    assert request["validation_result"]["computed"]["missing_documents"] == ["VENDOR_REGISTRATION"]

    uploaded = await upload(
        team.employee.client,
        team.employee.token,
        data=make_pdf(REGISTRATION_LINES),
        filename="registration.pdf",
        document_type="VENDOR_REGISTRATION",
        request_id=request["id"],
    )
    assert uploaded.status_code == 201, uploaded.text
    assert uploaded.json()["detected_document_type"] == "VENDOR_REGISTRATION"
    assert uploaded.json()["analysis"]["normalized"]["texts"]["registration_number"] == "HRB-884412"

    resubmitted = await team.employee.client.post(
        f"{API}/operations/{request['id']}/resubmit", json={}, headers=auth(team.employee.token)
    )
    assert resubmitted.status_code == 200, resubmitted.text
    assert resubmitted.json()["status"] == "PENDING_APPROVAL"
    assert resubmitted.json()["validation_result"]["valid"] is True
    assert resubmitted.json()["validation_result"]["approval_roles"] == ["MANAGER"]

    final = await approve_all_pending(team, request["id"])
    assert final["status"] == "COMPLETED"

    vendors = await team.employee.client.get(f"{API}/vendors", headers=auth(team.employee.token))
    assert vendors.status_code == 200  # everyone may look up vendors
    assert vendors.json()["total"] == 1
    vendor = vendors.json()["items"][0]
    assert vendor["legal_name"] == "Nimbus Logistics GmbH"
    assert vendor["registration_number"] == "HRB-884412"
    assert vendor["country"] == "DE"
    assert vendor["contact_email"] == "ops@nimbus-logistics.example.com"
    assert vendor["status"] == "ACTIVE"
    assert vendor["source_request_id"] == request["id"]

    procurement = await team.owner.client.get(
        f"{API}/notifications", headers=auth(team.owner.token)
    )
    assert any(n["kind"] == "vendor_created" for n in procurement.json()["items"])

    # Only admins/owners manage the register.
    for actor in (team.employee, team.manager):
        denied = await actor.client.patch(
            f"{API}/vendors/{vendor['id']}/status",
            json={"status": "INACTIVE"},
            headers=auth(actor.token),
        )
        assert denied.status_code == 403
    deactivated = await team.owner.client.patch(
        f"{API}/vendors/{vendor['id']}/status",
        json={"status": "INACTIVE"},
        headers=auth(team.owner.token),
    )
    assert deactivated.status_code == 200, deactivated.text
    assert deactivated.json()["status"] == "INACTIVE"
    search = await team.owner.client.get(
        f"{API}/vendors",
        params={"search": "nimbus", "status": "INACTIVE"},
        headers=auth(team.owner.token),
    )
    assert search.json()["total"] == 1


async def test_vendor_duplicates_and_document_cross_checks(client_factory) -> None:  # type: ignore[no-untyped-def]
    team = await setup_team(client_factory)
    first = await create_vendor_request(team.employee, registration=make_pdf(REGISTRATION_LINES))
    assert first["status"] == "PENDING_APPROVAL", first["validation_result"]

    # A second onboarding for the same contact while the first is in flight is only a warning.
    concurrent = await create_vendor_request(
        team.manager, registration=make_pdf(REGISTRATION_LINES), legal_name="Nimbus Logistics Ltd"
    )
    assert concurrent["status"] == "PENDING_APPROVAL"
    assert "duplicate_onboarding_in_progress" in issue_codes(concurrent)

    assert (await approve_all_pending(team, first["id"]))["status"] == "COMPLETED"

    # Now the vendor exists: same registration number → hard stop.
    duplicate = await create_vendor_request(
        team.employee,
        registration=make_pdf(REGISTRATION_LINES),
        legal_name="Nimbus Freight Holdings",
        contact_email="billing@nimbus-freight.example.com",
    )
    assert duplicate["status"] == "NEEDS_INFORMATION"
    assert "duplicate_vendor" in issue_codes(duplicate)
    assert duplicate["validation_result"]["computed"]["duplicate_vendor_id"]

    # Same (normalised) name with different registration/email → warning plus a document mismatch warning.
    similar = await create_vendor_request(
        team.employee,
        registration=make_pdf(
            [
                *REGISTRATION_LINES[:1],
                "Legal name: Acme Freight Services",
                "Company number: HRB-100200",
            ]
        ),
        legal_name="Nimbus Logistics AG",
        registration_number="HRB-100200",
        contact_email="hello@nimbus-ag.example.com",
    )
    assert similar["status"] == "PENDING_APPROVAL"
    codes = issue_codes(similar)
    assert "similar_vendor_name" in codes
    assert "name_mismatch_with_document" in codes
    assert all(i["severity"] == "warning" for i in similar["validation_result"]["issues"])


async def test_vendor_policy_required_fields_are_enforced(client_factory) -> None:  # type: ignore[no-untyped-def]
    team = await setup_team(client_factory)
    policies = (
        await team.owner.client.get(
            f"{API}/organizations/current/policies", headers=auth(team.owner.token)
        )
    ).json()
    policies["vendor"]["required_fields"] = [
        "legal_name",
        "country",
        "contact_email",
        "tax_id",
        "payment_terms",
    ]
    policies["vendor"]["approval_roles"] = ["OWNER"]
    updated = await team.owner.client.put(
        f"{API}/organizations/current/policies", json=policies, headers=auth(team.owner.token)
    )
    assert updated.status_code == 200, updated.text

    request = await create_vendor_request(team.employee, registration=make_pdf(REGISTRATION_LINES))
    assert request["status"] == "NEEDS_INFORMATION"
    issues = [
        i for i in request["validation_result"]["issues"] if i["code"] == "missing_required_field"
    ]
    assert [i["field"] for i in issues] == ["tax_id"]

    fixed = await team.employee.client.patch(
        f"{API}/operations/{request['id']}",
        json={"data": {**request["data"], "tax_id": "DE123456789"}},
        headers=auth(team.employee.token),
    )
    assert fixed.status_code == 200, fixed.text
    resubmitted = await team.employee.client.post(
        f"{API}/operations/{request['id']}/resubmit", json={}, headers=auth(team.employee.token)
    )
    assert resubmitted.status_code == 200, resubmitted.text
    assert resubmitted.json()["status"] == "PENDING_APPROVAL"
    approvals = await pending_approvals(team.owner, request["id"])
    assert approvals[0]["required_role"] == "OWNER"  # policy-driven routing

"""Default workflow templates, seeded per organisation and editable afterwards."""

from __future__ import annotations

import uuid
from typing import Any

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.operations.models import RequestType
from app.modules.workflows.models import StepType, WorkflowDefinition


def _step(name: str, step_type: StepType, **config: Any) -> dict[str, Any]:
    return {"name": name, "type": step_type.value, "config": config}


DEFAULT_DEFINITIONS: dict[RequestType, dict[str, Any]] = {
    RequestType.PURCHASE: {
        "key": "purchase-standard",
        "name": "Purchase request",
        "description": (
            "Documents are read, the request is summarised, policy thresholds pick the approvers, "
            "and an approved request becomes a purchase record."
        ),
        "steps": [
            _step("process_documents", StepType.PROCESS_DOCUMENTS),
            _step(
                "ai_enrich",
                StepType.AI_ENRICH,
                classification=True,
                summary=True,
                missing_information=True,
            ),
            _step("validate", StepType.VALIDATE, explain_with_ai=True),
            _step("approval", StepType.APPROVAL),
            _step("create_purchase_record", StepType.CREATE_RECORD, record="purchase"),
            _step("notify", StepType.NOTIFY, recipients=["submitter"]),
            _step("finalize", StepType.FINALIZE),
        ],
    },
    RequestType.EXPENSE: {
        "key": "expense-standard",
        "name": "Expense claim",
        "description": (
            "Receipts are OCR'd and extracted, limits and duplicates are checked, "
            "a manager approves, and the expense lands in the register with finance notified."
        ),
        "steps": [
            _step("process_documents", StepType.PROCESS_DOCUMENTS),
            _step(
                "ai_enrich",
                StepType.AI_ENRICH,
                classification=True,
                summary=True,
                missing_information=True,
            ),
            _step("validate", StepType.VALIDATE, explain_with_ai=True),
            _step("approval", StepType.APPROVAL),
            _step("create_expense_record", StepType.CREATE_RECORD, record="expense"),
            _step("notify", StepType.NOTIFY, recipients=["submitter", "finance"]),
            _step("finalize", StepType.FINALIZE),
        ],
    },
    RequestType.VENDOR_ONBOARDING: {
        "key": "vendor-onboarding-standard",
        "name": "Vendor onboarding",
        "description": (
            "Registration documents are extracted, mandatory data and duplicates are checked, "
            "procurement approves, and the vendor is created in the register."
        ),
        "steps": [
            _step("process_documents", StepType.PROCESS_DOCUMENTS),
            _step(
                "ai_enrich",
                StepType.AI_ENRICH,
                classification=True,
                summary=True,
                missing_information=True,
            ),
            _step("validate", StepType.VALIDATE, explain_with_ai=True),
            _step("approval", StepType.APPROVAL),
            _step("create_vendor", StepType.CREATE_RECORD, record="vendor"),
            _step("notify", StepType.NOTIFY, recipients=["submitter", "procurement"]),
            _step("finalize", StepType.FINALIZE),
        ],
    },
}


async def ensure_default_definitions(
    session: AsyncSession, organization_id: uuid.UUID
) -> list[WorkflowDefinition]:
    existing = (
        (
            await session.execute(
                select(WorkflowDefinition).where(
                    WorkflowDefinition.organization_id == organization_id
                )
            )
        )
        .scalars()
        .all()
    )
    by_key = {d.key for d in existing}
    created: list[WorkflowDefinition] = []
    for request_type, template in DEFAULT_DEFINITIONS.items():
        if template["key"] in by_key:
            continue
        definition = WorkflowDefinition(
            organization_id=organization_id,
            key=template["key"],
            name=template["name"],
            description=template["description"],
            request_type=request_type,
            version=1,
            is_active=True,
            steps=template["steps"],
        )
        session.add(definition)
        created.append(definition)
    if created:
        await session.flush()
    return [*existing, *created]


async def active_definition(
    session: AsyncSession, organization_id: uuid.UUID, request_type: RequestType
) -> WorkflowDefinition:
    stmt = (
        select(WorkflowDefinition)
        .where(
            WorkflowDefinition.organization_id == organization_id,
            WorkflowDefinition.request_type == request_type,
            WorkflowDefinition.is_active.is_(True),
        )
        .order_by(WorkflowDefinition.version.desc(), WorkflowDefinition.created_at.desc())
        .limit(1)
    )
    definition = (await session.execute(stmt)).scalar_one_or_none()
    if definition is None:
        await ensure_default_definitions(session, organization_id)
        definition = (await session.execute(stmt)).scalar_one_or_none()
    if definition is None:  # pragma: no cover - defaults always provide one
        raise RuntimeError(f"No active workflow definition for {request_type}")
    return definition

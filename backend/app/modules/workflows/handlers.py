"""Step handlers. Each one is idempotent: re-running after a crash must not duplicate effects."""

from __future__ import annotations

from collections.abc import Awaitable, Callable
from typing import Any

from app.core.permissions import Role
from app.modules.ai.exceptions import AIError
from app.modules.ai.services.recording import AIRecorder
from app.modules.ai.services.request_intelligence import (
    RequestIntelligenceService,
    document_context,
)
from app.modules.approvals.models import ApprovalStatus
from app.modules.approvals.service import ApprovalService
from app.modules.audit.events import AuditEntity, AuditEvent
from app.modules.audit.service import AuditService
from app.modules.documents.models import ProcessingStatus
from app.modules.documents.processing import DocumentProcessor
from app.modules.documents.service import DocumentService
from app.modules.integrations.webhooks import emit_event
from app.modules.notifications.service import NotificationService
from app.modules.operations.models import RequestStatus, RequestType
from app.modules.operations.policies import load_policies
from app.modules.operations.transitions import transition
from app.modules.operations.validation import RequestValidator
from app.modules.organizations.models import Organization
from app.modules.workflows.engine import StepContext, StepResult
from app.modules.workflows.models import StepType

Handler = Callable[[StepContext], Awaitable[StepResult]]

_DONE = {ProcessingStatus.COMPLETED, ProcessingStatus.NEEDS_REVIEW}


async def process_documents(ctx: StepContext) -> StepResult:
    documents = await DocumentService(ctx.session, settings=ctx.settings).for_request(
        ctx.request.id
    )
    processor = DocumentProcessor(ctx.session, settings=ctx.settings)
    processed = 0
    for document in documents:
        if document.processing_status in _DONE:
            continue
        await processor.process(
            document.id
        )  # raises DocumentProcessingError (retryable flag) on failure
        processed += 1
    documents = await DocumentService(ctx.session, settings=ctx.settings).for_request(
        ctx.request.id
    )
    return StepResult(
        status="completed",
        output={
            "processed_now": processed,
            "documents": [
                {
                    "id": str(d.id),
                    "filename": d.original_filename,
                    "status": d.processing_status.value,
                    "detected_type": d.detected_document_type.value
                    if d.detected_document_type
                    else None,
                }
                for d in documents
            ],
        },
    )


async def ai_enrich(ctx: StepContext) -> StepResult:
    documents = await DocumentService(ctx.session, settings=ctx.settings).for_request(
        ctx.request.id
    )
    extractions = {d.id: (d.analysis or {}).get("extraction") or {} for d in documents}
    docs_ctx = document_context(documents, extractions)
    service = RequestIntelligenceService(AIRecorder(ctx.session, settings=ctx.settings))
    output: dict[str, Any] = {}
    if ctx.config.get("classification", True):
        classification = (await service.classify(ctx.request, docs_ctx)).data
        ctx.request.ai_classification = classification.model_dump(mode="json")
        output["classification"] = ctx.request.ai_classification
    if ctx.config.get("summary", True):
        summary = (await service.summarize(ctx.request, docs_ctx)).data
        ctx.request.ai_summary = summary.summary
        output["summary"] = summary.model_dump(mode="json")
    if ctx.config.get("missing_information", True):
        missing = (await service.missing_information(ctx.request, docs_ctx)).data
        ctx.request.ai_missing_information = missing.model_dump(mode="json")
        output["missing_information"] = ctx.request.ai_missing_information
    await ctx.session.flush()
    return StepResult(status="completed", output=output)


async def validate(ctx: StepContext) -> StepResult:
    request = ctx.request
    if request.status == RequestStatus.PROCESSING:
        transition(request, RequestStatus.VALIDATING)
    organization = await ctx.session.get(Organization, request.organization_id)
    assert organization is not None
    policies = load_policies(organization.policies)
    documents = await DocumentService(ctx.session, settings=ctx.settings).for_request(request.id)
    result = await RequestValidator(ctx.session, policies).validate(request, documents)
    audit = AuditService(ctx.session)

    context = dict(ctx.execution.context)
    context["approval_roles"] = result.approval_roles
    ctx.execution.context = context

    if result.valid:
        request.validation_result = result.model_dump(mode="json")
        await audit.record(
            event_type=AuditEvent.REQUEST_VALIDATION_PASSED,
            entity_type=AuditEntity.REQUEST,
            entity_id=request.id,
            organization_id=request.organization_id,
            details={
                "warnings": [i.code for i in result.issues],
                "approval_roles": result.approval_roles,
            },
        )
        await ctx.session.flush()
        return StepResult(status="completed", output=result.model_dump(mode="json"))

    # Blocking issues → the submitter must correct the request. Explain in plain language.
    issues = [i.model_dump() for i in result.issues]
    explanation = "Your request cannot proceed yet:\n" + "\n".join(
        f"- {i.message}" for i in result.issues if i.severity == "error"
    )
    if ctx.config.get("explain_with_ai", True):
        try:
            hints_by_type: dict[str, dict[str, Any]] = {
                "purchase": {
                    "approval_tiers": [
                        t.model_dump(mode="json") for t in policies.purchase.approval_tiers
                    ]
                },
                "expense": {
                    "max_amount": str(policies.expense.max_amount),
                    "receipt_required_above": str(policies.expense.receipt_required_above),
                },
                "vendor": {
                    "required_documents": [d.value for d in policies.vendor.required_documents]
                },
            }
            hints = hints_by_type[request.request_type.value.lower().replace("_onboarding", "")]
            ai = RequestIntelligenceService(AIRecorder(ctx.session, settings=ctx.settings))
            explained = (await ai.explain_validation(request, issues, hints)).data
            actions = "".join(f"\n- {a}" for a in explained.suggested_actions)
            explanation = (
                f"{explained.explanation}{actions}" if explained.explanation else explanation
            )
        except AIError:
            pass  # the deterministic explanation above is always available
    result.explanation = explanation
    request.validation_result = result.model_dump(mode="json")
    request.information_request = explanation
    request.information_requested_by_user_id = None
    request.information_requested_at = result.evaluated_at
    transition(request, RequestStatus.NEEDS_INFORMATION)
    await audit.record(
        event_type=AuditEvent.REQUEST_VALIDATION_FAILED,
        entity_type=AuditEntity.REQUEST,
        entity_id=request.id,
        organization_id=request.organization_id,
        details={"issues": [i.code for i in result.issues if i.severity == "error"]},
    )
    await audit.record(
        event_type=AuditEvent.REQUEST_INFORMATION_REQUESTED,
        entity_type=AuditEntity.REQUEST,
        entity_id=request.id,
        organization_id=request.organization_id,
        details={"reference": request.reference, "source": "validation"},
    )
    await NotificationService(ctx.session, settings=ctx.settings).information_requested(
        request, requested_by=None, message=explanation
    )
    await emit_event(
        ctx.session,
        request.organization_id,
        "request.needs_information",
        {"request_id": str(request.id), "reference": request.reference, "issues": issues},
        dedupe=f"request.needs_information:{request.id}:{ctx.execution.id}",
    )
    context["paused_reason"] = "needs_information"
    ctx.execution.context = context
    await ctx.session.flush()
    return StepResult(
        status="waiting", output={**result.model_dump(mode="json"), "reason": "needs_information"}
    )


async def approval(ctx: StepContext) -> StepResult:
    request = ctx.request
    service = ApprovalService(ctx.session, settings=ctx.settings)
    roles = [Role(r) for r in ctx.execution.context.get("approval_roles") or [Role.MANAGER.value]]
    approvals = await service.for_execution(ctx.execution.id)

    if not approvals:
        if request.status == RequestStatus.VALIDATING:
            transition(request, RequestStatus.PENDING_APPROVAL)
        context = dict(ctx.execution.context)
        context["approval_tiers"] = [r.value for r in roles]
        ctx.execution.context = context
        await service.create_tier(
            request,
            execution_id=ctx.execution.id,
            sequence=1,
            role=roles[0],
            policy_rule={"tier": 1, "of": len(roles), "roles": [r.value for r in roles]},
        )
        return StepResult(
            status="waiting", output={"reason": "awaiting_approval", "tier": 1, "of": len(roles)}
        )

    if any(a.status == ApprovalStatus.REJECTED for a in approvals):
        rejected = next(a for a in approvals if a.status == ApprovalStatus.REJECTED)
        return StepResult(
            status="stop",
            outcome="rejected",
            output={
                "decision": "rejected",
                "reason": rejected.decision_reason,
                "approval_id": str(rejected.id),
            },
        )
    if any(a.status == ApprovalStatus.INFO_REQUESTED for a in approvals):
        return StepResult(status="waiting", output={"reason": "needs_information"})

    last = approvals[-1]
    if last.status == ApprovalStatus.PENDING:
        return StepResult(
            status="waiting",
            output={"reason": "awaiting_approval", "tier": last.sequence, "of": len(roles)},
        )

    approved = [a for a in approvals if a.status == ApprovalStatus.APPROVED]
    if len(approved) < len(roles):
        next_sequence = len(approved) + 1
        await service.create_tier(
            request,
            execution_id=ctx.execution.id,
            sequence=next_sequence,
            role=roles[next_sequence - 1],
            policy_rule={
                "tier": next_sequence,
                "of": len(roles),
                "roles": [r.value for r in roles],
            },
        )
        return StepResult(
            status="waiting",
            output={"reason": "awaiting_approval", "tier": next_sequence, "of": len(roles)},
        )

    if request.status == RequestStatus.PENDING_APPROVAL:
        transition(request, RequestStatus.APPROVED)
    summary = await service.approvers_summary(request.id)
    await NotificationService(ctx.session, settings=ctx.settings).request_approved(request, summary)
    await emit_event(
        ctx.session,
        request.organization_id,
        "request.approved",
        {"request_id": str(request.id), "reference": request.reference, "approvals": summary},
        dedupe=f"request.approved:{request.id}:{ctx.execution.id}",
    )
    await ctx.session.flush()
    return StepResult(status="completed", output={"decision": "approved", "approvals": summary})


async def create_record(ctx: StepContext) -> StepResult:
    from app.modules.expenses.service import ExpenseService
    from app.modules.purchases.service import PurchaseService
    from app.modules.vendors.service import VendorService

    request = ctx.request
    kind = (
        ctx.config.get("record")
        or {
            RequestType.PURCHASE: "purchase",
            RequestType.EXPENSE: "expense",
            RequestType.VENDOR_ONBOARDING: "vendor",
        }[request.request_type]
    )
    approvals = await ApprovalService(ctx.session, settings=ctx.settings).approvers_summary(
        request.id
    )
    key = f"{request.id}:{kind}_record"
    if kind == "purchase":
        record = await PurchaseService(ctx.session).create_from_request(
            request, approvals, idempotency_key=key
        )
        output = {
            "record_type": "purchase_record",
            "id": str(record.id),
            "reference": record.reference,
        }
    elif kind == "expense":
        expense = await ExpenseService(ctx.session).create_from_request(
            request, approvals, idempotency_key=key
        )
        output = {"record_type": "expense", "id": str(expense.id), "reference": expense.reference}
    else:
        vendor = await VendorService(ctx.session).create_from_request(request, idempotency_key=key)
        output = {"record_type": "vendor", "id": str(vendor.id), "reference": vendor.legal_name}
    context = dict(ctx.execution.context)
    context["record"] = output
    ctx.execution.context = context
    await ctx.session.flush()
    return StepResult(status="completed", output=output)


async def notify(ctx: StepContext) -> StepResult:
    request = ctx.request
    record = ctx.execution.context.get("record") or {}
    notifications = NotificationService(ctx.session, settings=ctx.settings)
    recipients = ctx.config.get("recipients") or ["submitter"]
    extra: list[Any] = []
    if "finance" in recipients or "procurement" in recipients:
        extra = await notifications.role_user_ids(request.organization_id, [Role.OWNER, Role.ADMIN])
    sent = await notifications.request_completed(
        request, record_reference=record.get("reference"), extra_recipients=extra
    )
    if request.request_type == RequestType.EXPENSE and record.get("reference"):
        await notifications.expense_recorded(request, record["reference"])
    if request.request_type == RequestType.VENDOR_ONBOARDING and record.get("reference"):
        await notifications.vendor_created(request, record["reference"])
    await emit_event(
        ctx.session,
        request.organization_id,
        "request.completed",
        {"request_id": str(request.id), "reference": request.reference, "record": record},
        dedupe=f"request.completed:{request.id}",
    )
    await ctx.session.flush()
    return StepResult(
        status="completed", output={"notifications_created": len(sent), "recipients": recipients}
    )


async def finalize(ctx: StepContext) -> StepResult:
    request = ctx.request
    if request.status == RequestStatus.APPROVED:
        transition(request, RequestStatus.COMPLETED)
    await AuditService(ctx.session).record(
        event_type=AuditEvent.REQUEST_COMPLETED,
        entity_type=AuditEntity.REQUEST,
        entity_id=request.id,
        organization_id=request.organization_id,
        details={"reference": request.reference, "record": ctx.execution.context.get("record")},
    )
    await ctx.session.flush()
    return StepResult(status="completed", output={"status": request.status.value})


HANDLERS: dict[StepType, Handler] = {
    StepType.PROCESS_DOCUMENTS: process_documents,
    StepType.AI_ENRICH: ai_enrich,
    StepType.VALIDATE: validate,
    StepType.APPROVAL: approval,
    StepType.CREATE_RECORD: create_record,
    StepType.NOTIFY: notify,
    StepType.FINALIZE: finalize,
}

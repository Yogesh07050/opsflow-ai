"""Deterministic business validation. No LLM is involved in anything decided here."""

from __future__ import annotations

import uuid
from dataclasses import dataclass, field
from datetime import date, timedelta
from decimal import Decimal
from typing import Any

from pydantic import ValidationError
from sqlalchemy import func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.permissions import Role
from app.core.time import utcnow
from app.modules.ai.normalize import parse_amount, parse_date
from app.modules.documents.models import Document, DocumentType, ProcessingStatus
from app.modules.operations.models import OperationRequest, RequestStatus, RequestType
from app.modules.operations.policies import OrganizationPolicies
from app.modules.operations.schemas import (
    ExpenseData,
    PurchaseData,
    ValidationIssue,
    ValidationResultRead,
    VendorData,
)
from app.modules.vendors.models import Vendor
from app.modules.vendors.normalize import normalize_email, normalize_name, normalize_registration

_PROCESSING = {ProcessingStatus.UPLOADED, ProcessingStatus.QUEUED, ProcessingStatus.PROCESSING}
_USABLE = {ProcessingStatus.COMPLETED, ProcessingStatus.NEEDS_REVIEW}


@dataclass
class DocumentFacts:
    """What validation may use from a processed document (normalised by the backend)."""

    document: Document
    effective_type: DocumentType
    total_amount: Decimal | None = None
    document_date: date | None = None
    currency: str | None = None
    texts: dict[str, str | None] = field(default_factory=dict)

    @classmethod
    def from_document(cls, document: Document) -> DocumentFacts:
        analysis = document.analysis or {}
        normalized = analysis.get("normalized") or {}
        amounts = normalized.get("amounts") or {}
        dates = normalized.get("dates") or {}
        effective = document.detected_document_type or document.document_type
        doc_date = None
        for key in ("receipt_date", "invoice_date", "quote_date", "document_date"):
            if dates.get(key):
                doc_date = parse_date(dates[key])
                break
        return cls(
            document=document,
            effective_type=effective,
            total_amount=parse_amount(amounts.get("total_amount")),
            document_date=doc_date,
            currency=normalized.get("currency"),
            texts=dict(normalized.get("texts") or {}),
        )


class RequestValidator:
    def __init__(self, session: AsyncSession, policies: OrganizationPolicies) -> None:
        self.session = session
        self.policies = policies

    async def validate(
        self, request: OperationRequest, documents: list[Document]
    ) -> ValidationResultRead:
        issues: list[ValidationIssue] = []
        computed: dict[str, Any] = {}
        facts = [DocumentFacts.from_document(d) for d in documents]

        for f in facts:
            status = f.document.processing_status
            if status in _PROCESSING:
                issues.append(
                    ValidationIssue(
                        code="document_still_processing",
                        field="documents",
                        message=f"{f.document.original_filename} is still being processed",
                    )
                )
            elif status == ProcessingStatus.FAILED:
                issues.append(
                    ValidationIssue(
                        code="document_processing_failed",
                        field="documents",
                        message=f"{f.document.original_filename} could not be processed; a reviewer should check it",
                        severity="warning",
                    )
                )
            elif status == ProcessingStatus.NEEDS_REVIEW:
                issues.append(
                    ValidationIssue(
                        code="document_needs_review",
                        field="documents",
                        message=f"{f.document.original_filename} was processed with low confidence",
                        severity="warning",
                    )
                )

        usable = [f for f in facts if f.document.processing_status in _USABLE]
        if request.request_type == RequestType.PURCHASE:
            roles = await self._validate_purchase(request, usable, issues, computed)
        elif request.request_type == RequestType.EXPENSE:
            roles = await self._validate_expense(request, usable, issues, computed)
        else:
            roles = await self._validate_vendor(request, usable, issues, computed)

        valid = not any(issue.severity == "error" for issue in issues)
        return ValidationResultRead(
            valid=valid,
            issues=issues,
            approval_roles=[r.value for r in roles],
            computed=computed,
            evaluated_at=utcnow(),
        )

    # ── Purchase ─────────────────────────────────────────────────────────────
    async def _validate_purchase(
        self,
        request: OperationRequest,
        facts: list[DocumentFacts],
        issues: list[ValidationIssue],
        computed: dict[str, Any],
    ) -> list[Role]:
        policy = self.policies.purchase
        try:
            data = PurchaseData.model_validate(request.data)
        except ValidationError as exc:
            for err in exc.errors():
                issues.append(
                    ValidationIssue(
                        code="invalid_field",
                        field=".".join(str(p) for p in err["loc"]),
                        message=err["msg"],
                    )
                )
            return policy.approval_tiers[-1].roles

        amount = data.estimated_amount
        tier = policy.tier_for(amount)
        computed.update(
            {
                "amount": str(amount),
                "currency": data.currency,
                "approval_tier": tier.label or "default",
            }
        )

        if data.currency != policy.currency:
            issues.append(
                ValidationIssue(
                    code="currency_not_allowed",
                    field="currency",
                    message=f"Purchases must be requested in {policy.currency} (got {data.currency})",
                )
            )
        if policy.max_amount is not None and amount > policy.max_amount:
            issues.append(
                ValidationIssue(
                    code="amount_over_policy_maximum",
                    field="estimated_amount",
                    message=f"The amount exceeds the organisation maximum of {policy.max_amount} {policy.currency}",
                )
            )
        if policy.allowed_categories and data.category not in policy.allowed_categories:
            issues.append(
                ValidationIssue(
                    code="category_not_in_policy",
                    field="category",
                    message=f"'{data.category}' is not one of the configured purchase categories",
                    severity="warning",
                )
            )
        if data.needed_by and data.needed_by < utcnow().date():
            issues.append(
                ValidationIssue(
                    code="needed_by_in_past",
                    field="needed_by",
                    message="The needed-by date is in the past",
                    severity="warning",
                )
            )

        quotes = [
            f
            for f in facts
            if f.effective_type in (DocumentType.PURCHASE_QUOTATION, DocumentType.INVOICE)
        ]
        if (
            policy.quotation_required_above is not None
            and amount > policy.quotation_required_above
            and not quotes
        ):
            issues.append(
                ValidationIssue(
                    code="quotation_required",
                    field="documents",
                    message=f"A supplier quotation is required for purchases above {policy.quotation_required_above} {policy.currency}",
                )
            )
        for quote in quotes:
            if quote.total_amount is None:
                continue
            variance = abs(quote.total_amount - amount) / amount
            computed["quotation_total"] = str(quote.total_amount)
            if variance > policy.quotation_variance_tolerance:
                issues.append(
                    ValidationIssue(
                        code="quotation_amount_mismatch",
                        field="estimated_amount",
                        message=(
                            f"The quotation total {quote.total_amount} differs from the requested amount {amount} "
                            f"by {variance:.0%}"
                        ),
                        severity="warning",
                    )
                )
            if quote.currency and quote.currency != data.currency:
                issues.append(
                    ValidationIssue(
                        code="quotation_currency_mismatch",
                        field="currency",
                        message=f"The quotation is in {quote.currency} but the request is in {data.currency}",
                        severity="warning",
                    )
                )
        return list(tier.roles)

    # ── Expense ──────────────────────────────────────────────────────────────
    async def _validate_expense(
        self,
        request: OperationRequest,
        facts: list[DocumentFacts],
        issues: list[ValidationIssue],
        computed: dict[str, Any],
    ) -> list[Role]:
        policy = self.policies.expense
        try:
            data = ExpenseData.model_validate(request.data)
        except ValidationError as exc:
            for err in exc.errors():
                issues.append(
                    ValidationIssue(
                        code="invalid_field",
                        field=".".join(str(p) for p in err["loc"]),
                        message=err["msg"],
                    )
                )
            return list(policy.approval_roles)

        today = utcnow().date()
        computed.update({"amount": str(data.amount), "currency": data.currency})

        if data.currency != policy.currency:
            issues.append(
                ValidationIssue(
                    code="currency_not_allowed",
                    field="currency",
                    message=f"Expenses must be claimed in {policy.currency} (got {data.currency})",
                )
            )
        if data.amount > policy.max_amount:
            issues.append(
                ValidationIssue(
                    code="expense_over_limit",
                    field="amount",
                    message=f"The amount exceeds the per-expense limit of {policy.max_amount} {policy.currency}",
                )
            )
        if data.expense_date > today:
            issues.append(
                ValidationIssue(
                    code="expense_date_in_future",
                    field="expense_date",
                    message="The expense date is in the future",
                )
            )
        elif (today - data.expense_date).days > policy.max_age_days:
            issues.append(
                ValidationIssue(
                    code="expense_too_old",
                    field="expense_date",
                    message=f"Expenses must be claimed within {policy.max_age_days} days",
                )
            )
        if policy.allowed_categories and data.category not in policy.allowed_categories:
            issues.append(
                ValidationIssue(
                    code="category_not_in_policy",
                    field="category",
                    message=f"'{data.category}' is not a configured expense category",
                    severity="warning",
                )
            )

        receipts = [f for f in facts if f.effective_type == DocumentType.EXPENSE_RECEIPT]
        if data.amount > policy.receipt_required_above and not receipts:
            issues.append(
                ValidationIssue(
                    code="receipt_required",
                    field="documents",
                    message=f"A receipt is required for expenses above {policy.receipt_required_above} {policy.currency}",
                )
            )
        for receipt in receipts:
            if receipt.total_amount is not None:
                computed["receipt_total"] = str(receipt.total_amount)
                if abs(receipt.total_amount - data.amount) > Decimal("0.01"):
                    issues.append(
                        ValidationIssue(
                            code="receipt_amount_mismatch",
                            field="amount",
                            message=f"The receipt total {receipt.total_amount} does not match the claimed amount {data.amount}",
                            severity="warning",
                        )
                    )
            if receipt.document_date and abs((receipt.document_date - data.expense_date).days) > 3:
                issues.append(
                    ValidationIssue(
                        code="receipt_date_mismatch",
                        field="expense_date",
                        message=f"The receipt is dated {receipt.document_date.isoformat()} but the claim says {data.expense_date.isoformat()}",
                        severity="warning",
                    )
                )

        # Duplicate detection (deterministic): same receipt file, or same merchant/amount/date.
        receipt_hashes = [f.document.sha256 for f in receipts]
        if receipt_hashes:
            dup_docs = (
                await self.session.execute(
                    select(Document.id, Document.request_id).where(
                        Document.organization_id == request.organization_id,
                        Document.sha256.in_(receipt_hashes),
                        Document.request_id.is_not(None),
                        Document.request_id != request.id,
                    )
                )
            ).all()
            if dup_docs:
                issues.append(
                    ValidationIssue(
                        code="duplicate_receipt",
                        field="documents",
                        message="This receipt file was already submitted with another request",
                    )
                )
                computed["duplicate_receipt_request_ids"] = sorted({str(r) for _, r in dup_docs})

        window_start = data.expense_date - timedelta(days=policy.duplicate_window_days)
        window_end = data.expense_date + timedelta(days=policy.duplicate_window_days)
        similar = (
            await self.session.execute(
                select(OperationRequest.id, OperationRequest.reference).where(
                    OperationRequest.organization_id == request.organization_id,
                    OperationRequest.request_type == RequestType.EXPENSE,
                    OperationRequest.id != request.id,
                    OperationRequest.status.not_in(
                        [RequestStatus.DRAFT, RequestStatus.CANCELLED, RequestStatus.REJECTED]
                    ),
                    OperationRequest.amount == data.amount,
                    func.lower(OperationRequest.data["merchant"].astext)
                    == data.merchant.strip().lower(),
                    OperationRequest.data["expense_date"].astext.between(
                        window_start.isoformat(), window_end.isoformat()
                    ),
                )
            )
        ).all()
        if similar:
            issues.append(
                ValidationIssue(
                    code="duplicate_expense_suspected",
                    field="amount",
                    message=(
                        "An expense with the same merchant and amount already exists: "
                        + ", ".join(ref for _, ref in similar)
                    ),
                )
            )
            computed["duplicate_expense_references"] = [ref for _, ref in similar]
        return list(policy.approval_roles)

    # ── Vendor ───────────────────────────────────────────────────────────────
    async def _validate_vendor(
        self,
        request: OperationRequest,
        facts: list[DocumentFacts],
        issues: list[ValidationIssue],
        computed: dict[str, Any],
    ) -> list[Role]:
        policy = self.policies.vendor
        try:
            data = VendorData.model_validate(request.data)
        except ValidationError as exc:
            for err in exc.errors():
                issues.append(
                    ValidationIssue(
                        code="invalid_field",
                        field=".".join(str(p) for p in err["loc"]),
                        message=err["msg"],
                    )
                )
            return list(policy.approval_roles)

        payload = data.model_dump()
        for field_name in policy.required_fields:
            if not payload.get(field_name):
                issues.append(
                    ValidationIssue(
                        code="missing_required_field",
                        field=field_name,
                        message=f"{field_name.replace('_', ' ').capitalize()} is required by your vendor policy",
                    )
                )
        if policy.categories and data.category and data.category not in policy.categories:
            issues.append(
                ValidationIssue(
                    code="category_not_in_policy",
                    field="category",
                    message=f"'{data.category}' is not a configured vendor category",
                    severity="warning",
                )
            )

        present_types = {f.effective_type for f in facts} | {
            f.document.document_type for f in facts
        }
        missing_docs = [t for t in policy.required_documents if t not in present_types]
        if missing_docs:
            issues.append(
                ValidationIssue(
                    code="missing_document",
                    field="documents",
                    message="Required documents are missing: "
                    + ", ".join(t.value.replace("_", " ").title() for t in missing_docs),
                )
            )
        computed["missing_documents"] = [t.value for t in missing_docs]

        # Cross-check the registration document against the submitted name.
        for f in facts:
            if f.effective_type == DocumentType.VENDOR_REGISTRATION:
                doc_name = f.texts.get("legal_name")
                if doc_name and normalize_name(doc_name) != normalize_name(data.legal_name):
                    issues.append(
                        ValidationIssue(
                            code="name_mismatch_with_document",
                            field="legal_name",
                            message=f"The registration document names '{doc_name}' but the request says '{data.legal_name}'",
                            severity="warning",
                        )
                    )

        # Duplicate vendors (register) and concurrent onboarding requests.
        reg = normalize_registration(data.registration_number)
        email = normalize_email(data.contact_email)
        name_key = normalize_name(data.legal_name)
        conditions = [Vendor.normalized_name == name_key]
        if reg:
            conditions.append(Vendor.normalized_registration_number == reg)
        if email:
            conditions.append(Vendor.contact_email == email)
        vendors = (
            (
                await self.session.execute(
                    select(Vendor).where(
                        Vendor.organization_id == request.organization_id, or_(*conditions)
                    )
                )
            )
            .scalars()
            .all()
        )
        for vendor in vendors:
            if (reg and vendor.normalized_registration_number == reg) or (
                email and vendor.contact_email == email
            ):
                issues.append(
                    ValidationIssue(
                        code="duplicate_vendor",
                        field="registration_number"
                        if reg and vendor.normalized_registration_number == reg
                        else "contact_email",
                        message=f"A vendor with the same details already exists: {vendor.legal_name}",
                    )
                )
                computed["duplicate_vendor_id"] = str(vendor.id)
                break
            if vendor.normalized_name == name_key:
                issues.append(
                    ValidationIssue(
                        code="similar_vendor_name",
                        field="legal_name",
                        message=f"A vendor with a very similar name already exists: {vendor.legal_name}",
                        severity="warning",
                    )
                )
                computed["similar_vendor_id"] = str(vendor.id)

        in_progress = (
            (
                await self.session.execute(
                    select(OperationRequest.reference).where(
                        OperationRequest.organization_id == request.organization_id,
                        OperationRequest.request_type == RequestType.VENDOR_ONBOARDING,
                        OperationRequest.id != request.id,
                        OperationRequest.status.not_in(
                            [
                                RequestStatus.DRAFT,
                                RequestStatus.CANCELLED,
                                RequestStatus.REJECTED,
                                RequestStatus.COMPLETED,
                            ]
                        ),
                        func.lower(OperationRequest.data["contact_email"].astext) == (email or ""),
                    )
                )
            )
            .scalars()
            .all()
        )
        if in_progress:
            issues.append(
                ValidationIssue(
                    code="duplicate_onboarding_in_progress",
                    field="contact_email",
                    message="Another onboarding request for this vendor is already in progress: "
                    + ", ".join(in_progress),
                    severity="warning",
                )
            )
        return list(policy.approval_roles)


def issues_as_dicts(result: ValidationResultRead) -> list[dict[str, Any]]:
    return [issue.model_dump() for issue in result.issues]


def request_ids_from_computed(computed: dict[str, Any]) -> list[uuid.UUID]:
    return [uuid.UUID(v) for v in computed.get("duplicate_receipt_request_ids", [])]

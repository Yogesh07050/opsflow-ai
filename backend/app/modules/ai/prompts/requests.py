"""Task descriptions for request-level intelligence."""

from __future__ import annotations

import json
from typing import Any

from app.modules.ai.prompts.documents import truncate_document_text
from app.modules.operations.models import RequestType

MAX_CONTEXT_CHARS = 16_000


def _request_block(
    request_type: RequestType,
    title: str,
    description: str,
    data: dict[str, Any],
    documents: list[dict[str, Any]],
) -> str:
    doc_lines = []
    for doc in documents:
        extracted = json.dumps(doc.get("extracted_fields") or {}, ensure_ascii=False)
        doc_lines.append(
            f"- {doc.get('filename')} (declared {doc.get('document_type')}, detected "
            f"{doc.get('detected_type') or 'n/a'}, status {doc.get('processing_status')}): {extracted}"
        )
    docs = "\n".join(doc_lines) if doc_lines else "- none attached"
    text = (
        f"Request type: {request_type.value}\n"
        f"Title: {title}\n"
        f"Description: {description or '(none)'}\n"
        f"Structured data: {json.dumps(data, ensure_ascii=False, default=str)}\n"
        f"Attached documents and the facts extracted from them:\n{docs}"
    )
    return truncate_document_text(text, MAX_CONTEXT_CHARS)


def classification_task() -> str:
    return (
        "Read an internal business request and decide what it really is. Set request_type to the type "
        "the content describes (PURCHASE = buying goods/services before spending, EXPENSE = reimbursing "
        "money already spent, VENDOR_ONBOARDING = registering a new supplier), say whether it matches the "
        "declared type, pick a short spending category, suggest a priority from LOW, NORMAL, HIGH, URGENT "
        "based only on stated deadlines or business impact, and give a confidence."
    )


def summary_task() -> str:
    return (
        "Write a neutral summary of this request for the manager who must approve it: what is being "
        "asked, for how much, from whom, and why. Mention the key supporting facts from the documents. "
        "Under risks, list only concrete concerns visible in the data (missing receipt, amount mismatch "
        "between request and quotation, vague justification). Do not recommend a decision."
    )


def missing_information_task() -> str:
    return (
        "Determine whether this request has everything an approver needs. Compare the structured data "
        "with the attached documents. Flag fields that are empty, contradictory, or unsupported by any "
        "document as missing, say why, and mark each as required or recommended. Write short, polite "
        "questions the submitter could answer to fix each gap. If nothing is missing set complete to true."
    )


def validation_explanation_task() -> str:
    return (
        "Deterministic business rules rejected or flagged a request. Explain the issues to the submitter "
        "in plain, friendly language (no rule codes), and list concrete actions that would resolve them. "
        "Do not invent rules that are not listed."
    )


def request_input(
    request_type: RequestType,
    title: str,
    description: str,
    data: dict[str, Any],
    documents: list[dict[str, Any]],
) -> str:
    return _request_block(request_type, title, description, data, documents)


def validation_explanation_input(
    request_title: str, issues: list[dict[str, Any]], policy_hints: dict[str, Any]
) -> str:
    return (
        f"Request: {request_title}\n"
        f"Issues raised by the rules engine: {json.dumps(issues, ensure_ascii=False, default=str)}\n"
        f"Relevant policy settings: {json.dumps(policy_hints, ensure_ascii=False, default=str)}"
    )

"""Task descriptions for document classification and extraction."""

from __future__ import annotations

from app.modules.ai.schemas.documents import EXPECTED_FIELDS
from app.modules.documents.models import DocumentType

MAX_DOCUMENT_CHARS = 24_000


def truncate_document_text(text: str, limit: int = MAX_DOCUMENT_CHARS) -> str:
    if len(text) <= limit:
        return text
    head = text[: int(limit * 0.75)]
    tail = text[-int(limit * 0.2) :]
    return f"{head}\n\n[... {len(text) - len(head) - len(tail)} characters omitted ...]\n\n{tail}"


def classification_task() -> str:
    types = ", ".join(t.value for t in DocumentType)
    return (
        "Classify the business document whose extracted text follows. "
        f"Choose exactly one document_type from: {types}. "
        "INVOICE = a bill requesting payment; PURCHASE_QUOTATION = an offer/quote/proforma before purchase; "
        "EXPENSE_RECEIPT = proof of a completed payment (shop, restaurant, taxi, hotel); "
        "VENDOR_REGISTRATION = company registration, tax certificate, supplier onboarding or bank details form; "
        "SUPPORTING = any other relevant business document; UNKNOWN = unreadable or unrelated. "
        "Report your confidence honestly; OCR noise should lower it."
    )


def classification_input(filename: str, declared_type: DocumentType, text: str) -> str:
    return (
        f"File name: {filename}\n"
        f"Uploader declared it as: {declared_type.value}\n\n"
        f'Extracted text:\n"""\n{truncate_document_text(text)}\n"""'
    )


def extraction_task(document_type: DocumentType) -> str:
    fields = EXPECTED_FIELDS[document_type]
    return (
        f"Extract structured data from a {document_type.value.replace('_', ' ').lower()}. "
        f"Return the fields {', '.join(fields)} under `fields`, each with the value exactly as written "
        "(amounts as plain numbers without currency symbols or thousands separators, dates as YYYY-MM-DD), "
        "a confidence between 0 and 1, and a short evidence quote copied from the text. "
        "Use value null for anything that is not present — never guess. "
        "List line items under `line_items` when the document itemises them. "
        "Put any expected field you could not find in `missing_fields`, and anything suspicious "
        "(totals that do not add up, unreadable sections, hand-written edits) in `warnings`. "
        f"Set document_type to {document_type.value}."
    )


def extraction_input(filename: str, text: str) -> str:
    return f'File name: {filename}\n\nDocument text:\n"""\n{truncate_document_text(text)}\n"""'

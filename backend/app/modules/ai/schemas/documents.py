"""What the model is asked to return for documents. Validated before anything is stored."""

from __future__ import annotations

from typing import Any

from pydantic import BaseModel, Field

from app.modules.documents.models import DocumentType


class DocumentClassification(BaseModel):
    document_type: DocumentType
    confidence: float = Field(ge=0, le=1)
    language: str | None = Field(default=None, description="ISO 639-1 code, null if unsure")
    reasoning: str = Field(max_length=400)


class ExtractedField(BaseModel):
    value: str | float | int | bool | None = Field(
        description="The value exactly as it appears in the document, or null when absent"
    )
    confidence: float = Field(ge=0, le=1)
    evidence: str | None = Field(
        default=None, max_length=300, description="Short quote from the text"
    )


class ExtractedLineItem(BaseModel):
    description: str = Field(max_length=300)
    quantity: float | None = None
    unit_price: float | None = None
    total: float | None = None


class DocumentExtraction(BaseModel):
    document_type: DocumentType
    fields: dict[str, ExtractedField] = Field(default_factory=dict)
    line_items: list[ExtractedLineItem] = Field(default_factory=list)
    missing_fields: list[str] = Field(default_factory=list)
    warnings: list[str] = Field(default_factory=list)


# Field names the extractor is asked for, per document type. Keeping this list here (not in the
# prompt text) means validation, normalisation and UI labels stay in sync.
EXPECTED_FIELDS: dict[DocumentType, list[str]] = {
    DocumentType.INVOICE: [
        "vendor_name",
        "vendor_address",
        "invoice_number",
        "invoice_date",
        "due_date",
        "currency",
        "subtotal",
        "tax_amount",
        "total_amount",
        "payment_terms",
        "customer_name",
    ],
    DocumentType.PURCHASE_QUOTATION: [
        "vendor_name",
        "vendor_address",
        "quote_number",
        "quote_date",
        "valid_until",
        "currency",
        "subtotal",
        "tax_amount",
        "total_amount",
        "payment_terms",
        "customer_name",
    ],
    DocumentType.EXPENSE_RECEIPT: [
        "merchant_name",
        "merchant_address",
        "receipt_date",
        "receipt_time",
        "currency",
        "subtotal",
        "tax_amount",
        "tip_amount",
        "total_amount",
        "payment_method",
        "card_last4",
    ],
    DocumentType.VENDOR_REGISTRATION: [
        "legal_name",
        "trading_name",
        "registration_number",
        "tax_id",
        "country",
        "address",
        "contact_name",
        "contact_email",
        "contact_phone",
        "bank_name",
        "iban_last4",
        "website",
    ],
    DocumentType.SUPPORTING: ["title", "document_date", "issuer", "summary"],
    DocumentType.UNKNOWN: ["title", "document_date", "issuer", "summary"],
}

# Fields whose absence should be flagged to a reviewer.
IMPORTANT_FIELDS: dict[DocumentType, list[str]] = {
    DocumentType.INVOICE: ["vendor_name", "total_amount", "invoice_date", "currency"],
    DocumentType.PURCHASE_QUOTATION: ["vendor_name", "total_amount", "currency"],
    DocumentType.EXPENSE_RECEIPT: ["merchant_name", "total_amount", "receipt_date"],
    DocumentType.VENDOR_REGISTRATION: ["legal_name", "country"],
    DocumentType.SUPPORTING: [],
    DocumentType.UNKNOWN: [],
}


def extraction_summary(extraction: DocumentExtraction) -> dict[str, Any]:
    """Compact view for API responses: plain values plus confidence."""
    return {
        "document_type": extraction.document_type.value,
        "fields": {
            name: {"value": f.value, "confidence": f.confidence, "evidence": f.evidence}
            for name, f in extraction.fields.items()
        },
        "line_items": [item.model_dump() for item in extraction.line_items],
        "missing_fields": extraction.missing_fields,
        "warnings": extraction.warnings,
    }

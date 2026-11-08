"""Turn loosely-typed model output into typed values, flagging what could not be parsed.

The model returns strings/numbers as they appear in the document; the backend decides what they
mean. Nothing here guesses: unparseable values become ``None`` plus a warning.
"""

from __future__ import annotations

import re
from dataclasses import dataclass, field
from datetime import date, datetime
from decimal import ROUND_HALF_UP, Decimal, InvalidOperation
from typing import Any

from app.modules.ai.schemas.documents import DocumentExtraction, ExtractedField

_AMOUNT_CLEAN = re.compile(r"[^\d,.\-]")
_DATE_FORMATS = (
    "%Y-%m-%d",
    "%d/%m/%Y",
    "%m/%d/%Y",
    "%d.%m.%Y",
    "%d-%m-%Y",
    "%Y/%m/%d",
    "%d %b %Y",
    "%d %B %Y",
    "%b %d, %Y",
    "%B %d, %Y",
)
MIN_CONFIDENCE = 0.5


def parse_amount(value: Any) -> Decimal | None:
    if value is None or isinstance(value, bool):
        return None
    if isinstance(value, int | float):
        return Decimal(str(value)).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
    text = _AMOUNT_CLEAN.sub("", str(value)).strip()
    if not text:
        return None
    # "1.234,56" (EU) vs "1,234.56" (US): the last separator is the decimal mark.
    if "," in text and "." in text:
        if text.rfind(",") > text.rfind("."):
            text = text.replace(".", "").replace(",", ".")
        else:
            text = text.replace(",", "")
    elif "," in text:
        text = text.replace(",", ".") if re.search(r",\d{1,2}$", text) else text.replace(",", "")
    try:
        return Decimal(text).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
    except InvalidOperation:
        return None


def parse_date(value: Any) -> date | None:
    if value is None or isinstance(value, bool | int | float):
        return None
    text = str(value).strip()
    if not text:
        return None
    for fmt in _DATE_FORMATS:
        try:
            return datetime.strptime(text, fmt).date()
        except ValueError:
            continue
    try:
        return date.fromisoformat(text[:10])
    except ValueError:
        return None


def parse_text(value: Any) -> str | None:
    if value is None or isinstance(value, bool):
        return None
    text = str(value).strip()
    return text or None


def parse_currency(value: Any) -> str | None:
    text = parse_text(value)
    if not text:
        return None
    symbols = {"$": "USD", "€": "EUR", "£": "GBP", "₹": "INR", "¥": "JPY"}
    if text in symbols:
        return symbols[text]
    match = re.search(r"\b([A-Za-z]{3})\b", text)
    return match.group(1).upper() if match else None


AMOUNT_FIELDS = {"subtotal", "tax_amount", "tip_amount", "total_amount"}
DATE_FIELDS = {
    "invoice_date",
    "due_date",
    "quote_date",
    "valid_until",
    "receipt_date",
    "document_date",
}


@dataclass
class NormalizedDocument:
    document_type: str
    amounts: dict[str, Decimal | None] = field(default_factory=dict)
    dates: dict[str, date | None] = field(default_factory=dict)
    texts: dict[str, str | None] = field(default_factory=dict)
    currency: str | None = None
    low_confidence_fields: list[str] = field(default_factory=list)
    unparseable_fields: list[str] = field(default_factory=list)

    def as_json(self) -> dict[str, Any]:
        return {
            "document_type": self.document_type,
            "amounts": {k: (str(v) if v is not None else None) for k, v in self.amounts.items()},
            "dates": {k: (v.isoformat() if v else None) for k, v in self.dates.items()},
            "texts": self.texts,
            "currency": self.currency,
            "low_confidence_fields": self.low_confidence_fields,
            "unparseable_fields": self.unparseable_fields,
        }


def normalize_extraction(extraction: DocumentExtraction) -> NormalizedDocument:
    result = NormalizedDocument(document_type=extraction.document_type.value)
    for name, item in extraction.fields.items():
        if item.value is not None and item.confidence < MIN_CONFIDENCE:
            result.low_confidence_fields.append(name)
        if name in AMOUNT_FIELDS:
            parsed_amount = parse_amount(item.value)
            result.amounts[name] = parsed_amount
            if item.value is not None and parsed_amount is None:
                result.unparseable_fields.append(name)
        elif name in DATE_FIELDS:
            parsed_date = parse_date(item.value)
            result.dates[name] = parsed_date
            if item.value is not None and parsed_date is None:
                result.unparseable_fields.append(name)
        elif name == "currency":
            result.currency = parse_currency(item.value)
            if item.value is not None and result.currency is None:
                result.unparseable_fields.append(name)
        else:
            result.texts[name] = parse_text(item.value)
    return result


def field_value(extraction: DocumentExtraction, name: str) -> ExtractedField | None:
    return extraction.fields.get(name)

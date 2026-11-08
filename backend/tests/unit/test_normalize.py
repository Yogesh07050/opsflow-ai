from __future__ import annotations

from datetime import date
from decimal import Decimal

import pytest

from app.modules.ai.normalize import normalize_extraction, parse_amount, parse_currency, parse_date
from app.modules.ai.schemas.documents import DocumentExtraction, ExtractedField
from app.modules.documents.models import DocumentType


@pytest.mark.parametrize(
    ("raw", "expected"),
    [
        ("7,200.00", Decimal("7200.00")),
        ("7200", Decimal("7200.00")),
        ("1.234,56", Decimal("1234.56")),
        ("$ 184.00", Decimal("184.00")),
        ("USD 12,5", Decimal("12.50")),
        (184, Decimal("184.00")),
        (12.345, Decimal("12.35")),
        ("", None),
        (None, None),
        ("n/a", None),
        (True, None),
    ],
)
def test_parse_amount(raw: object, expected: Decimal | None) -> None:
    assert parse_amount(raw) == expected


@pytest.mark.parametrize(
    ("raw", "expected"),
    [
        ("2026-11-04", date(2026, 11, 4)),
        ("04/11/2026", date(2026, 11, 4)),
        ("4 Nov 2026", date(2026, 11, 4)),
        ("November 4, 2026", date(2026, 11, 4)),
        ("2026-11-04T10:00:00", date(2026, 11, 4)),
        ("yesterday", None),
        (None, None),
    ],
)
def test_parse_date(raw: object, expected: date | None) -> None:
    assert parse_date(raw) == expected


def test_parse_currency() -> None:
    assert parse_currency("$") == "USD"
    assert parse_currency("eur") == "EUR"
    assert parse_currency("Total in GBP") == "GBP"
    assert parse_currency("") is None


def test_normalize_extraction_flags_unparseable_and_low_confidence_fields() -> None:
    extraction = DocumentExtraction(
        document_type=DocumentType.INVOICE,
        fields={
            "vendor_name": ExtractedField(
                value="Nimbus Tech", confidence=0.95, evidence="Vendor: Nimbus Tech"
            ),
            "total_amount": ExtractedField(value="7,200.00", confidence=0.9),
            "tax_amount": ExtractedField(value="n/a", confidence=0.4),
            "invoice_date": ExtractedField(value="2026-11-04", confidence=0.9),
            "due_date": ExtractedField(value="soon", confidence=0.3),
            "currency": ExtractedField(value="USD", confidence=0.9),
        },
    )
    normalized = normalize_extraction(extraction)
    assert normalized.amounts["total_amount"] == Decimal("7200.00")
    assert normalized.amounts["tax_amount"] is None
    assert normalized.dates["invoice_date"] == date(2026, 11, 4)
    assert normalized.dates["due_date"] is None
    assert normalized.currency == "USD"
    assert normalized.texts["vendor_name"] == "Nimbus Tech"
    assert set(normalized.unparseable_fields) == {"tax_amount", "due_date"}
    assert set(normalized.low_confidence_fields) == {"tax_amount", "due_date"}
    assert normalized.as_json()["amounts"]["total_amount"] == "7200.00"

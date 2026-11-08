"""Real PyMuPDF and Tesseract runs on generated documents — no mocks."""

from __future__ import annotations

from app.modules.documents.extraction import extract_text
from app.modules.documents.models import ExtractionMethod
from tests.fakes import QUOTATION_LINES, RECEIPT_LINES, make_pdf, make_png, make_scanned_pdf


def test_digital_pdf_uses_the_text_layer() -> None:
    result = extract_text(make_pdf(QUOTATION_LINES), "application/pdf")
    assert result.method == ExtractionMethod.PYMUPDF
    assert result.page_count == 1
    assert result.ocr_pages == 0
    assert "Nimbus Tech Ltd" in result.text
    assert "7,200.00" in result.text
    assert result.text.startswith("[page 1]")


def test_scanned_pdf_falls_back_to_ocr() -> None:
    result = extract_text(
        make_scanned_pdf(["RECEIPT", "Merchant: Hartley Bistro", "Total 184.00 USD"]),
        "application/pdf",
    )
    assert result.method == ExtractionMethod.TESSERACT
    assert result.ocr_pages == 1
    assert "184.00" in result.text
    assert "Hartley" in result.text


def test_png_image_is_ocrd() -> None:
    result = extract_text(make_png(RECEIPT_LINES), "image/png")
    assert result.method == ExtractionMethod.TESSERACT
    assert "184.00" in result.text
    assert "Bistro" in result.text


def test_blank_image_reports_no_text() -> None:
    result = extract_text(make_png([" "]), "image/png")
    assert result.method == ExtractionMethod.NONE
    assert result.text == ""
    assert result.warnings

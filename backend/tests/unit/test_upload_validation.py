from __future__ import annotations

import pytest

from app.core.exceptions import ValidationFailedError
from app.modules.documents.validation import MAX_UPLOAD_BYTES, validate_upload
from tests.fakes import make_pdf, make_png


def test_valid_pdf() -> None:
    result = validate_upload("quote.PDF", "application/pdf", make_pdf(["hello"]))
    assert result.content_type == "application/pdf"
    assert result.page_count == 1
    assert result.filename == "quote.PDF"


def test_valid_png_with_octet_stream_declared_type() -> None:
    result = validate_upload("receipt.png", "application/octet-stream", make_png(["x"]))
    assert result.content_type == "image/png"
    assert result.page_count == 1


@pytest.mark.parametrize(
    ("filename", "declared", "data", "code"),
    [
        ("notes.docx", "application/vnd.openxmlformats", b"PK\x03\x04", "unsupported_file_type"),
        ("", "application/pdf", b"%PDF-1.4", "invalid_filename"),
        ("empty.pdf", "application/pdf", b"", "empty_file"),
        ("fake.pdf", "application/pdf", b"not really a pdf", "content_signature_mismatch"),
        ("mismatch.png", "image/jpeg", b"\x89PNG\r\n\x1a\n" + b"0" * 10, "content_type_mismatch"),
        ("broken.pdf", "application/pdf", b"%PDF-1.4 garbage", "pdf_invalid"),
        ("broken.png", "image/png", b"\x89PNG\r\n\x1a\n" + b"0" * 10, "image_invalid"),
    ],
)
def test_rejections(filename: str, declared: str, data: bytes, code: str) -> None:
    with pytest.raises(ValidationFailedError) as exc_info:
        validate_upload(filename, declared, data)
    assert exc_info.value.code == code


def test_size_limit() -> None:
    data = b"%PDF-" + b"0" * (MAX_UPLOAD_BYTES + 1)
    with pytest.raises(ValidationFailedError) as exc_info:
        validate_upload("big.pdf", "application/pdf", data)
    assert exc_info.value.code == "file_too_large"


def test_path_components_are_stripped() -> None:
    result = validate_upload("../../etc/passwd.pdf", "application/pdf", make_pdf(["x"]))
    assert result.filename == "passwd.pdf"

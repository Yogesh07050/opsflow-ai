"""Upload validation: extension, declared MIME type, real content signature, size and parseability."""

from __future__ import annotations

import io
from dataclasses import dataclass
from pathlib import PurePosixPath

from app.core.exceptions import ValidationFailedError

MAX_UPLOAD_BYTES = 20 * 1024 * 1024  # 20 MB; nginx caps requests at 25 MB

ALLOWED: dict[str, tuple[str, ...]] = {
    # extension → acceptable declared content types
    ".pdf": ("application/pdf", "application/x-pdf"),
    ".png": ("image/png",),
    ".jpg": ("image/jpeg", "image/jpg"),
    ".jpeg": ("image/jpeg", "image/jpg"),
}

_SIGNATURES: dict[str, bytes | tuple[bytes, ...]] = {
    "application/pdf": b"%PDF-",
    "image/png": b"\x89PNG\r\n\x1a\n",
    "image/jpeg": (b"\xff\xd8\xff",),
}


@dataclass(frozen=True)
class ValidatedUpload:
    filename: str
    content_type: str  # canonical
    size_bytes: int
    page_count: int | None


def _canonical_type(extension: str) -> str:
    return {
        ".pdf": "application/pdf",
        ".png": "image/png",
        ".jpg": "image/jpeg",
        ".jpeg": "image/jpeg",
    }[extension]


def _matches_signature(content_type: str, data: bytes) -> bool:
    expected = _SIGNATURES[content_type]
    if isinstance(expected, bytes):
        return data.startswith(expected)
    return any(data.startswith(sig) for sig in expected)


def validate_upload(filename: str, declared_type: str | None, data: bytes) -> ValidatedUpload:
    name = PurePosixPath(filename or "").name
    if not name:
        raise ValidationFailedError("A file name is required", code="invalid_filename")
    extension = PurePosixPath(name).suffix.lower()
    if extension not in ALLOWED:
        raise ValidationFailedError(
            "Unsupported file type. Upload a PDF, PNG or JPEG.",
            code="unsupported_file_type",
            details={"allowed": sorted(ALLOWED)},
        )
    if not data:
        raise ValidationFailedError("The uploaded file is empty", code="empty_file")
    if len(data) > MAX_UPLOAD_BYTES:
        raise ValidationFailedError(
            f"The file exceeds the {MAX_UPLOAD_BYTES // (1024 * 1024)} MB limit",
            code="file_too_large",
        )

    canonical = _canonical_type(extension)
    declared = (declared_type or "").split(";")[0].strip().lower()
    if declared and declared not in ALLOWED[extension] and declared != "application/octet-stream":
        raise ValidationFailedError(
            "The declared content type does not match the file extension",
            code="content_type_mismatch",
        )
    if not _matches_signature(canonical, data):
        raise ValidationFailedError(
            "The file content does not match its extension", code="content_signature_mismatch"
        )

    page_count: int | None = None
    if canonical == "application/pdf":
        import pymupdf

        try:
            with pymupdf.open(stream=data, filetype="pdf") as doc:  # type: ignore[no-untyped-call]
                if doc.is_encrypted and not doc.authenticate(""):
                    raise ValidationFailedError(
                        "Encrypted PDFs are not supported", code="pdf_encrypted"
                    )
                page_count = doc.page_count
        except ValidationFailedError:
            raise
        except Exception as exc:
            raise ValidationFailedError("The PDF could not be opened", code="pdf_invalid") from exc
        if not page_count:
            raise ValidationFailedError("The PDF has no pages", code="pdf_empty")
    else:
        from PIL import Image, UnidentifiedImageError

        try:
            with Image.open(io.BytesIO(data)) as image:
                image.verify()
        except (UnidentifiedImageError, OSError, ValueError) as exc:
            raise ValidationFailedError(
                "The image could not be decoded", code="image_invalid"
            ) from exc
        page_count = 1

    return ValidatedUpload(
        filename=name[:255], content_type=canonical, size_bytes=len(data), page_count=page_count
    )

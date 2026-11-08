"""Text extraction: PyMuPDF for digital PDFs, Tesseract OCR for scans and images.

Pure functions over bytes so they can be unit-tested without storage or a database. CPU-bound
work is meant to be called from ``asyncio.to_thread`` (see ``extract_text_async``).
"""

from __future__ import annotations

import asyncio
import io
import logging
from dataclasses import dataclass, field

from app.modules.documents.models import ExtractionMethod

logger = logging.getLogger(__name__)

# Fewer characters than this per page means the PDF is probably scanned → OCR it.
MIN_CHARS_PER_PAGE = 40
OCR_DPI = 200
MAX_OCR_PAGES = 20
MAX_TEXT_CHARS = 200_000


@dataclass
class ExtractedText:
    text: str
    method: ExtractionMethod
    page_count: int
    ocr_pages: int = 0
    warnings: list[str] = field(default_factory=list)

    @property
    def char_count(self) -> int:
        return len(self.text)


def _ocr_image_bytes(png: bytes) -> str:
    import pytesseract
    from PIL import Image, ImageOps

    with Image.open(io.BytesIO(png)) as image:
        prepared = ImageOps.autocontrast(ImageOps.grayscale(image))
        if prepared.width < 1200:  # upscale small captures — Tesseract likes ~300 dpi
            scale = 1200 / prepared.width
            prepared = prepared.resize((1200, int(prepared.height * scale)))
        return str(pytesseract.image_to_string(prepared, config="--psm 6"))


def extract_pdf_text(data: bytes) -> ExtractedText:
    import pymupdf

    warnings: list[str] = []
    with pymupdf.open(stream=data, filetype="pdf") as doc:  # type: ignore[no-untyped-call]
        page_count = doc.page_count
        texts: list[str] = []
        sparse_pages: list[int] = []
        for index, page in enumerate(doc):
            text = page.get_text("text").strip()
            texts.append(text)
            if len(text) < MIN_CHARS_PER_PAGE:
                sparse_pages.append(index)

        method = ExtractionMethod.PYMUPDF
        ocr_pages = 0
        if sparse_pages:
            for index in sparse_pages[:MAX_OCR_PAGES]:
                try:
                    pixmap = doc[index].get_pixmap(dpi=OCR_DPI)
                    ocr_text = _ocr_image_bytes(pixmap.tobytes("png")).strip()
                except Exception as exc:
                    warnings.append(f"OCR failed on page {index + 1}: {exc.__class__.__name__}")
                    continue
                ocr_pages += 1
                if ocr_text:
                    texts[index] = ocr_text
            if len(sparse_pages) > MAX_OCR_PAGES:
                warnings.append(f"OCR limited to the first {MAX_OCR_PAGES} sparse pages")
            if ocr_pages:
                method = (
                    ExtractionMethod.TESSERACT
                    if ocr_pages == page_count
                    else ExtractionMethod.PYMUPDF_AND_TESSERACT
                )

    combined = "\n\n".join(f"[page {i + 1}]\n{t}" for i, t in enumerate(texts) if t).strip()
    if len(combined) > MAX_TEXT_CHARS:
        combined = combined[:MAX_TEXT_CHARS]
        warnings.append("Extracted text truncated")
    if not combined:
        method = ExtractionMethod.NONE
        warnings.append("No text could be extracted")
    return ExtractedText(
        text=combined, method=method, page_count=page_count, ocr_pages=ocr_pages, warnings=warnings
    )


def extract_image_text(data: bytes) -> ExtractedText:
    warnings: list[str] = []
    try:
        text = _ocr_image_bytes(data).strip()
    except Exception as exc:
        logger.warning("OCR failed: %s", exc)
        return ExtractedText(
            text="",
            method=ExtractionMethod.NONE,
            page_count=1,
            warnings=[f"OCR failed: {exc.__class__.__name__}"],
        )
    if not text:
        warnings.append("No text could be recognised in the image")
        return ExtractedText(text="", method=ExtractionMethod.NONE, page_count=1, warnings=warnings)
    return ExtractedText(
        text=text[:MAX_TEXT_CHARS], method=ExtractionMethod.TESSERACT, page_count=1, ocr_pages=1
    )


def extract_text(data: bytes, content_type: str) -> ExtractedText:
    if content_type == "application/pdf":
        return extract_pdf_text(data)
    return extract_image_text(data)


async def extract_text_async(data: bytes, content_type: str) -> ExtractedText:
    return await asyncio.to_thread(extract_text, data, content_type)

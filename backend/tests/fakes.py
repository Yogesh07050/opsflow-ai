"""Deterministic stand-ins for the LLM, plus document builders used across the suite."""

from __future__ import annotations

import io
import json
import re
import uuid
from collections.abc import Callable, Sequence
from typing import Any

import httpx

from app.modules.ai.providers.base import AIProvider, ChatMessage, RawCompletion
from app.modules.ai.schemas import TokenUsage
from tests.conftest import API
from tests.helpers import auth

SCHEMA_TITLES = (
    "DocumentClassification",
    "DocumentExtraction",
    "RequestClassification",
    "RequestSummary",
    "MissingInformation",
    "ValidationExplanation",
    "PingReply",
)
_TITLE_RE = re.compile(r'"title":\s*"(' + "|".join(SCHEMA_TITLES) + r')"')
_AMOUNT_RE = re.compile(r"(?:Total|TOTAL|Amount due|Grand total)[^\d]{0,20}([\d][\d,]*\.\d{2})")
_DATE_RE = re.compile(r"\b(\d{4}-\d{2}-\d{2})\b")
_PARTY_RE = re.compile(r"(?:Vendor|Supplier|Merchant|Legal name|From)\s*:\s*([^\n]+)")
_REG_RE = re.compile(
    r"(?:Registration(?: number| no\.?)?|Company number)\s*:\s*([A-Z0-9-]+)", re.IGNORECASE
)
_EMAIL_RE = re.compile(r"[\w.+-]+@[\w-]+\.[\w.]+")


def _declared_type(user: str) -> str:
    match = re.search(r"Uploader declared it as: ([A-Z_]+)", user)
    return match.group(1) if match else "SUPPORTING"


def _classification(user: str) -> dict[str, Any]:
    upper = user.upper()
    if "QUOTATION" in upper or "QUOTE" in upper:
        kind = "PURCHASE_QUOTATION"
    elif "RECEIPT" in upper:
        kind = "EXPENSE_RECEIPT"
    elif "INVOICE" in upper:
        kind = "INVOICE"
    elif "REGISTRATION" in upper or "COMPANY NUMBER" in upper:
        kind = "VENDOR_REGISTRATION"
    else:
        kind = _declared_type(user)
    return {
        "document_type": kind,
        "confidence": 0.95,
        "language": "en",
        "reasoning": "keywords in the text",
    }


def _field(value: Any, evidence: str | None = None, confidence: float = 0.9) -> dict[str, Any]:
    return {"value": value, "confidence": confidence, "evidence": evidence}


def _extraction(system: str, user: str) -> dict[str, Any]:
    kind_match = re.search(r"Set document_type to ([A-Z_]+)", system)
    kind = kind_match.group(1) if kind_match else "SUPPORTING"
    fields: dict[str, Any] = {}
    missing: list[str] = []
    amount = _AMOUNT_RE.search(user)
    date = _DATE_RE.search(user)
    party = _PARTY_RE.search(user)
    reg = _REG_RE.search(user)
    email = _EMAIL_RE.search(user)

    if kind in ("INVOICE", "PURCHASE_QUOTATION"):
        fields["vendor_name"] = _field(
            party.group(1).strip() if party else None, party.group(0) if party else None
        )
        fields["total_amount"] = _field(
            amount.group(1).replace(",", "") if amount else None,
            amount.group(0) if amount else None,
        )
        fields["currency"] = _field("USD" if "USD" in user or "$" in user else None)
        fields["invoice_date" if kind == "INVOICE" else "quote_date"] = _field(
            date.group(1) if date else None
        )
    elif kind == "EXPENSE_RECEIPT":
        fields["merchant_name"] = _field(party.group(1).strip() if party else None)
        fields["total_amount"] = _field(
            amount.group(1).replace(",", "") if amount else None,
            amount.group(0) if amount else None,
        )
        fields["currency"] = _field("USD" if "USD" in user or "$" in user else None)
        fields["receipt_date"] = _field(date.group(1) if date else None)
    elif kind == "VENDOR_REGISTRATION":
        fields["legal_name"] = _field(party.group(1).strip() if party else None)
        fields["registration_number"] = _field(reg.group(1) if reg else None)
        fields["contact_email"] = _field(email.group(0) if email else None)
        fields["country"] = _field("DE" if "Germany" in user else "US")
    else:
        fields["title"] = _field(user.splitlines()[0][:80] if user else None)
    for name, item in fields.items():
        if item["value"] is None:
            missing.append(name)
    return {
        "document_type": kind,
        "fields": fields,
        "line_items": [],
        "missing_fields": missing,
        "warnings": [],
    }


def _request_classification(user: str) -> dict[str, Any]:
    match = re.search(r"Request type: ([A-Z_]+)", user)
    return {
        "request_type": match.group(1) if match else "PURCHASE",
        "matches_declared_type": True,
        "category": "Hardware",
        "suggested_priority": "NORMAL",
        "confidence": 0.9,
        "reasoning": "The description matches the declared type.",
    }


DEFAULT_RESPONSES: dict[str, Callable[[str, str], dict[str, Any]]] = {
    "DocumentClassification": lambda _s, u: _classification(u),
    "DocumentExtraction": _extraction,
    "RequestClassification": lambda _s, u: _request_classification(u),
    "RequestSummary": lambda _s, _u: {
        "summary": "A routine request with supporting documents attached.",
        "key_points": ["Amount and vendor are stated", "Documents are attached"],
        "risks": [],
    },
    "MissingInformation": lambda _s, _u: {
        "complete": True,
        "missing": [],
        "questions_for_submitter": [],
    },
    "ValidationExplanation": lambda _s, _u: {
        "explanation": "Some policy requirements are not met yet.",
        "suggested_actions": ["Attach the missing document", "Check the amount"],
    },
    "PingReply": lambda _s, _u: {"message": "pong", "number": 42},
}


class ScriptedAIProvider(AIProvider):
    """Returns deterministic, schema-valid JSON; individual tests override per schema or inject failures."""

    name = "fake"
    model = "fake-1"
    base_url = None

    def __init__(self) -> None:
        self.responses: dict[str, Callable[[str, str], dict[str, Any]] | dict[str, Any]] = {}
        self.calls: list[tuple[str, str]] = []
        self.fail_with: Exception | None = None
        self.fail_schemas: set[str] = set()

    async def complete(
        self,
        messages: Sequence[ChatMessage],
        *,
        temperature: float,
        max_tokens: int,
        timeout: float,
        json_mode: bool = True,
    ) -> RawCompletion:
        system = messages[0].content
        user = messages[-1].content
        match = _TITLE_RE.search(system)
        title = match.group(1) if match else "unknown"
        self.calls.append((title, user))
        if self.fail_with is not None and (not self.fail_schemas or title in self.fail_schemas):
            raise self.fail_with
        handler = self.responses.get(title, DEFAULT_RESPONSES.get(title))
        if handler is None:
            raise AssertionError(f"ScriptedAIProvider has no response for schema {title}")
        data = handler(system, user) if callable(handler) else handler
        return RawCompletion(
            text=json.dumps(data),
            usage=TokenUsage(input_tokens=50, output_tokens=20),
            model=self.model,
        )

    def calls_for(self, title: str) -> list[str]:
        return [u for t, u in self.calls if t == title]


# ── Document builders ────────────────────────────────────────────────────────


def make_pdf(lines: Sequence[str]) -> bytes:
    import pymupdf

    doc = pymupdf.open()
    page = doc.new_page()
    y = 72
    for line in lines:
        page.insert_text((72, y), line, fontsize=12)
        y += 18
    data = doc.tobytes()
    doc.close()
    return bytes(data)


def make_png(lines: Sequence[str], *, width: int = 1400) -> bytes:
    from PIL import Image, ImageDraw, ImageFont

    font = ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf", 40)
    height = 60 + 60 * len(lines)
    image = Image.new("RGB", (width, height), "white")
    draw = ImageDraw.Draw(image)
    for index, line in enumerate(lines):
        draw.text((40, 30 + index * 60), line, fill="black", font=font)
    buffer = io.BytesIO()
    image.save(buffer, format="PNG")
    return buffer.getvalue()


def make_scanned_pdf(lines: Sequence[str]) -> bytes:
    """A PDF whose only content is a raster image → forces the OCR path."""
    import pymupdf

    png = make_png(lines)
    doc = pymupdf.open()
    page = doc.new_page(width=595, height=842)
    page.insert_image(page.rect, stream=png)
    data = doc.tobytes()
    doc.close()
    return bytes(data)


QUOTATION_LINES = [
    "QUOTATION",
    "Vendor: Nimbus Tech Ltd",
    "Quote number: Q-2026-118",
    "Date: 2026-11-04",
    "3 x MacBook Pro 14 at 2,400.00 USD",
    "Subtotal 7,200.00 USD",
    "Total 7,200.00 USD",
]

RECEIPT_LINES = [
    "RECEIPT",
    "Merchant: Hartley Bistro",
    "Date: 2026-11-03",
    "Dinner for 4",
    "Total 184.00 USD",
    "Paid by card",
]

REGISTRATION_LINES = [
    "CERTIFICATE OF REGISTRATION",
    "Legal name: Nimbus Logistics GmbH",
    "Company number: HRB-884412",
    "Country: Germany",
    "Contact: ops@nimbus-logistics.example",
]


async def upload(
    client: httpx.AsyncClient,
    token: str,
    *,
    data: bytes,
    filename: str = "quotation.pdf",
    content_type: str = "application/pdf",
    document_type: str = "PURCHASE_QUOTATION",
    request_id: uuid.UUID | str | None = None,
) -> httpx.Response:
    form: dict[str, str] = {"document_type": document_type}
    if request_id is not None:
        form["request_id"] = str(request_id)
    return await client.post(
        f"{API}/documents/upload",
        files={"file": (filename, data, content_type)},
        data=form,
        headers=auth(token),
    )

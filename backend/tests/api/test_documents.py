"""Upload → private storage → text extraction → AI analysis, all inline through the API."""

from __future__ import annotations

from tests.conftest import API
from tests.fakes import QUOTATION_LINES, RECEIPT_LINES, make_pdf, make_png, make_scanned_pdf, upload
from tests.helpers import auth, invite_and_join, register_and_create_org


async def test_pdf_upload_is_stored_extracted_and_analysed(
    client_factory, fake_ai, memory_storage
) -> None:  # type: ignore[no-untyped-def]
    org = await register_and_create_org(client_factory())
    response = await upload(org.owner.client, org.owner.token, data=make_pdf(QUOTATION_LINES))
    assert response.status_code == 201, response.text
    body = response.json()
    assert body["processing_status"] == "completed"
    assert body["content_type"] == "application/pdf"
    assert body["page_count"] == 1
    assert body["extraction_method"] == "pymupdf"
    assert body["detected_document_type"] == "PURCHASE_QUOTATION"
    assert body["analysis"]["extraction"]["fields"]["total_amount"]["value"] == "7200.00"
    assert body["analysis"]["normalized"]["amounts"]["total_amount"] == "7200.00"
    assert body["analysis"]["classification"]["confidence"] == 0.95
    assert body["uploaded_by"]["id"] == org.owner.user_id
    assert len(body["sha256"]) == 64

    # The bytes live in private storage under a tenant-prefixed key.
    assert len(memory_storage._objects) == 1
    key = next(iter(memory_storage._objects))
    assert key.startswith(org.id)

    # Both AI calls were recorded and used the document text.
    assert fake_ai.calls_for("DocumentClassification") and fake_ai.calls_for("DocumentExtraction")
    assert "Nimbus Tech Ltd" in fake_ai.calls_for("DocumentExtraction")[0]

    text = await org.owner.client.get(
        f"{API}/documents/{body['id']}/text", headers=auth(org.owner.token)
    )
    assert "7,200.00" in text.json()["extracted_text"]

    download = await org.owner.client.get(
        f"{API}/documents/{body['id']}/download", headers=auth(org.owner.token)
    )
    assert download.status_code == 200
    assert download.headers["content-type"].startswith("application/pdf")
    assert download.content.startswith(b"%PDF-")


async def test_scanned_pdf_and_images_go_through_ocr(client_factory) -> None:  # type: ignore[no-untyped-def]
    org = await register_and_create_org(client_factory())
    scanned = await upload(
        org.owner.client,
        org.owner.token,
        data=make_scanned_pdf(RECEIPT_LINES),
        filename="receipt.pdf",
        document_type="EXPENSE_RECEIPT",
    )
    assert scanned.status_code == 201, scanned.text
    assert scanned.json()["extraction_method"] == "tesseract"
    assert scanned.json()["detected_document_type"] == "EXPENSE_RECEIPT"
    assert scanned.json()["analysis"]["normalized"]["amounts"]["total_amount"] == "184.00"

    image = await upload(
        org.owner.client,
        org.owner.token,
        data=make_png(RECEIPT_LINES),
        filename="receipt.png",
        content_type="image/png",
        document_type="EXPENSE_RECEIPT",
    )
    assert image.status_code == 201, image.text
    assert image.json()["extraction_method"] == "tesseract"
    assert (
        "Hartley"
        in (
            await org.owner.client.get(
                f"{API}/documents/{image.json()['id']}/text", headers=auth(org.owner.token)
            )
        ).json()["extracted_text"]
    )


async def test_invalid_uploads_are_rejected(client_factory) -> None:  # type: ignore[no-untyped-def]
    org = await register_and_create_org(client_factory())
    bad_type = await upload(
        org.owner.client,
        org.owner.token,
        data=b"hello",
        filename="notes.txt",
        content_type="text/plain",
    )
    assert bad_type.status_code == 422
    assert bad_type.json()["error"]["code"] == "unsupported_file_type"

    fake_pdf = await upload(
        org.owner.client, org.owner.token, data=b"not a pdf at all", filename="fake.pdf"
    )
    assert fake_pdf.status_code == 422
    assert fake_pdf.json()["error"]["code"] == "content_signature_mismatch"


async def test_unreadable_document_needs_review_without_calling_the_model(
    client_factory, fake_ai
) -> None:  # type: ignore[no-untyped-def]
    org = await register_and_create_org(client_factory())
    response = await upload(
        org.owner.client,
        org.owner.token,
        data=make_png([" "]),
        filename="blank.png",
        content_type="image/png",
    )
    assert response.status_code == 201
    assert response.json()["processing_status"] == "needs_review"
    assert "No text could be extracted" in response.json()["analysis"]["review_reasons"][0]
    assert fake_ai.calls == []


async def test_ai_failure_marks_the_document_failed_and_reprocess_recovers(
    client_factory, fake_ai
) -> None:  # type: ignore[no-untyped-def]
    from app.modules.ai.exceptions import AIProviderError

    org = await register_and_create_org(client_factory())
    fake_ai.fail_with = AIProviderError(
        "groq returned HTTP 500: boom", upstream_status=500, retryable=True
    )
    response = await upload(org.owner.client, org.owner.token, data=make_pdf(QUOTATION_LINES))
    assert (
        response.status_code == 201
    )  # the upload itself succeeds; processing is recorded as failed
    assert response.json()["processing_status"] == "failed"
    assert "ai_provider_error" in response.json()["processing_error"]

    fake_ai.fail_with = None
    reprocessed = await org.owner.client.post(
        f"{API}/documents/{response.json()['id']}/process", headers=auth(org.owner.token)
    )
    assert reprocessed.status_code == 200, reprocessed.text
    assert reprocessed.json()["processing_status"] == "completed"
    assert reprocessed.json()["processing_attempts"] == 2


async def test_visibility_and_library_filters(client_factory) -> None:  # type: ignore[no-untyped-def]
    org = await register_and_create_org(client_factory())
    employee = await invite_and_join(org, "EMPLOYEE", client_factory())
    manager = await invite_and_join(org, "MANAGER", client_factory())

    mine = await upload(
        employee.client,
        employee.token,
        data=make_pdf(["Employee file"]),
        filename="mine.pdf",
        document_type="SUPPORTING",
    )
    theirs = await upload(
        org.owner.client,
        org.owner.token,
        data=make_pdf(["Owner file"]),
        filename="theirs.pdf",
        document_type="SUPPORTING",
    )
    assert mine.status_code == 201 and theirs.status_code == 201

    listing = await employee.client.get(f"{API}/documents", headers=auth(employee.token))
    assert [d["original_filename"] for d in listing.json()["items"]] == ["mine.pdf"]
    forbidden = await employee.client.get(
        f"{API}/documents/{theirs.json()['id']}", headers=auth(employee.token)
    )
    assert forbidden.status_code == 404

    all_docs = await manager.client.get(
        f"{API}/documents", params={"search": ".pdf"}, headers=auth(manager.token)
    )
    assert all_docs.json()["total"] == 2
    only_supporting = await manager.client.get(
        f"{API}/documents",
        params={"document_type": "SUPPORTING", "processing_status": "completed"},
        headers=auth(manager.token),
    )
    assert only_supporting.json()["total"] == 2

    # Other organisations never see the files.
    other = await register_and_create_org(client_factory(), name="Other Co")
    assert (
        await other.owner.client.get(f"{API}/documents", headers=auth(other.owner.token))
    ).json()["total"] == 0
    assert (
        await other.owner.client.get(
            f"{API}/documents/{mine.json()['id']}/download", headers=auth(other.owner.token)
        )
    ).status_code == 404


async def test_delete_removes_the_object_and_the_row(client_factory, memory_storage) -> None:  # type: ignore[no-untyped-def]
    org = await register_and_create_org(client_factory())
    created = await upload(
        org.owner.client,
        org.owner.token,
        data=make_pdf(["bye"]),
        filename="bye.pdf",
        document_type="SUPPORTING",
    )
    assert len(memory_storage._objects) == 1
    deleted = await org.owner.client.delete(
        f"{API}/documents/{created.json()['id']}", headers=auth(org.owner.token)
    )
    assert deleted.status_code == 204
    assert memory_storage._objects == {}
    assert (
        await org.owner.client.get(
            f"{API}/documents/{created.json()['id']}", headers=auth(org.owner.token)
        )
    ).status_code == 404

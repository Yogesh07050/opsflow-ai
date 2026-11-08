"""Documents can live in PostgreSQL when no object storage bucket is available."""

from __future__ import annotations

from collections.abc import Iterator

import pytest
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import get_settings
from app.modules.documents.models import StoredObject
from app.modules.documents.storage import DatabaseStorage, set_storage
from tests.conftest import API
from tests.fakes import QUOTATION_LINES, make_pdf, upload
from tests.flows import setup_team
from tests.helpers import auth


@pytest.fixture
def database_storage() -> Iterator[None]:
    settings = get_settings()
    previous = settings.storage_backend
    settings.storage_backend = "database"
    set_storage(None)  # drop the test-suite's in-memory override for this test
    try:
        yield
    finally:
        settings.storage_backend = previous


async def test_upload_process_download_and_delete_through_the_database(
    client_factory, database_storage, db_session: AsyncSession
) -> None:  # type: ignore[no-untyped-def]
    team = await setup_team(client_factory)
    data = make_pdf(QUOTATION_LINES)
    uploaded = await upload(team.employee.client, team.employee.token, data=data)
    assert uploaded.status_code == 201, uploaded.text
    document = uploaded.json()
    assert (
        document["processing_status"] == "completed"
    )  # the processor read the bytes back from PostgreSQL
    assert document["detected_document_type"] == "PURCHASE_QUOTATION"

    count = (await db_session.execute(select(func.count()).select_from(StoredObject))).scalar_one()
    assert count == 1
    stored = (await db_session.execute(select(StoredObject))).scalar_one()
    assert stored.size_bytes == len(data) and stored.content_type == "application/pdf"

    downloaded = await team.employee.client.get(
        f"{API}/documents/{document['id']}/download", headers=auth(team.employee.token)
    )
    assert downloaded.status_code == 200
    assert downloaded.content == data

    deleted = await team.employee.client.delete(
        f"{API}/documents/{document['id']}", headers=auth(team.employee.token)
    )
    assert deleted.status_code == 204
    assert (
        await db_session.execute(select(func.count()).select_from(StoredObject))
    ).scalar_one() == 0


async def test_database_backend_primitives(db_session: AsyncSession) -> None:
    storage = DatabaseStorage(db_session)
    await storage.put("org/abc/file.bin", b"hello", "application/octet-stream")
    assert await storage.exists("org/abc/file.bin")
    assert await storage.get("org/abc/file.bin") == b"hello"
    await storage.put("org/abc/file.bin", b"hello again", "application/octet-stream")  # overwrite
    assert await storage.get("org/abc/file.bin") == b"hello again"
    await storage.delete("org/abc/file.bin")
    assert not await storage.exists("org/abc/file.bin")
    await storage.delete("org/abc/file.bin")  # idempotent

"""Private object storage behind a small interface.

Backends: S3-compatible buckets (MinIO locally, R2/B2/AWS in production), PostgreSQL rows
(``STORAGE_BACKEND=database`` — for hosts without object storage such as Render's free tier)
and memory (tests).
"""

from __future__ import annotations

import asyncio
import logging
from abc import ABC, abstractmethod
from typing import Any

from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import Settings, get_settings
from app.core.exceptions import AppError, NotFoundError

logger = logging.getLogger(__name__)


class StorageError(AppError):
    status_code = 503
    code = "storage_unavailable"
    retryable = True  # object storage hiccups are transient; tasks may retry


class StorageBackend(ABC):
    @abstractmethod
    async def put(self, key: str, data: bytes, content_type: str) -> None: ...

    @abstractmethod
    async def get(self, key: str) -> bytes: ...

    @abstractmethod
    async def delete(self, key: str) -> None: ...

    @abstractmethod
    async def exists(self, key: str) -> bool: ...


class MemoryStorage(StorageBackend):
    """In-process storage for tests and local experiments."""

    def __init__(self) -> None:
        self._objects: dict[str, tuple[bytes, str]] = {}

    async def put(self, key: str, data: bytes, content_type: str) -> None:
        self._objects[key] = (data, content_type)

    async def get(self, key: str) -> bytes:
        try:
            return self._objects[key][0]
        except KeyError as exc:
            raise NotFoundError("Stored object not found", code="object_not_found") from exc

    async def delete(self, key: str) -> None:
        self._objects.pop(key, None)

    async def exists(self, key: str) -> bool:
        return key in self._objects


class S3Storage(StorageBackend):
    """boto3 against any S3-compatible endpoint. Calls run in a worker thread (boto3 is sync)."""

    def __init__(self, settings: Settings) -> None:
        import boto3
        from botocore.config import Config as BotoConfig

        self.bucket = settings.s3_bucket
        self._client = boto3.client(
            "s3",
            endpoint_url=settings.s3_endpoint_url,
            aws_access_key_id=settings.s3_access_key,
            aws_secret_access_key=settings.s3_secret_key,
            region_name=settings.s3_region,
            use_ssl=settings.s3_use_ssl,
            config=BotoConfig(
                signature_version="s3v4",
                s3={"addressing_style": "path"},
                retries={"max_attempts": 3, "mode": "standard"},
                connect_timeout=5,
                read_timeout=30,
            ),
        )

    def _ensure_bucket_sync(self) -> None:
        from botocore.exceptions import ClientError

        try:
            self._client.head_bucket(Bucket=self.bucket)
        except ClientError as exc:
            code = exc.response.get("Error", {}).get("Code", "")
            if code not in ("404", "NoSuchBucket", "NotFound"):
                raise
            self._client.create_bucket(Bucket=self.bucket)
            logger.info("Created storage bucket %s", self.bucket)

    async def ensure_bucket(self) -> None:
        try:
            await asyncio.to_thread(self._ensure_bucket_sync)
        except Exception as exc:
            raise StorageError(
                f"Object storage is not reachable: {exc.__class__.__name__}"
            ) from exc

    async def put(self, key: str, data: bytes, content_type: str) -> None:
        try:
            await asyncio.to_thread(
                self._client.put_object,
                Bucket=self.bucket,
                Key=key,
                Body=data,
                ContentType=content_type,
            )
        except Exception as exc:
            raise StorageError(
                f"Upload to object storage failed: {exc.__class__.__name__}"
            ) from exc

    async def get(self, key: str) -> bytes:
        from botocore.exceptions import ClientError

        def _read() -> bytes:
            response: dict[str, Any] = self._client.get_object(Bucket=self.bucket, Key=key)
            return bytes(response["Body"].read())

        try:
            return await asyncio.to_thread(_read)
        except ClientError as exc:
            if exc.response.get("Error", {}).get("Code") in ("NoSuchKey", "404"):
                raise NotFoundError("Stored object not found", code="object_not_found") from exc
            raise StorageError("Download from object storage failed") from exc
        except Exception as exc:
            raise StorageError(
                f"Download from object storage failed: {exc.__class__.__name__}"
            ) from exc

    async def delete(self, key: str) -> None:
        try:
            await asyncio.to_thread(self._client.delete_object, Bucket=self.bucket, Key=key)
        except Exception as exc:
            raise StorageError("Delete in object storage failed") from exc

    async def exists(self, key: str) -> bool:
        from botocore.exceptions import ClientError

        try:
            await asyncio.to_thread(self._client.head_object, Bucket=self.bucket, Key=key)
            return True
        except ClientError:
            return False


class DatabaseStorage(StorageBackend):
    """Objects as rows in ``stored_objects``, inside the caller's transaction.

    A document's bytes and its metadata row therefore commit (or roll back) together. Suitable for
    demos and small teams on hosts without object storage; the free PostgreSQL tiers hold roughly
    a thousand typical receipts or a few dozen large scans.
    """

    def __init__(self, session: AsyncSession) -> None:
        self.session = session

    async def put(self, key: str, data: bytes, content_type: str) -> None:
        from app.modules.documents.models import StoredObject

        existing = await self.session.get(StoredObject, key)
        if existing is None:
            self.session.add(
                StoredObject(key=key, content_type=content_type, size_bytes=len(data), data=data)
            )
        else:
            existing.content_type = content_type
            existing.size_bytes = len(data)
            existing.data = data
        await self.session.flush()

    async def get(self, key: str) -> bytes:
        from app.modules.documents.models import StoredObject

        stored = await self.session.get(StoredObject, key)
        if stored is None:
            raise NotFoundError("Stored object not found", code="object_not_found")
        return bytes(stored.data)

    async def delete(self, key: str) -> None:
        from app.modules.documents.models import StoredObject

        stored = await self.session.get(StoredObject, key)
        if stored is not None:
            await self.session.delete(stored)
            await self.session.flush()

    async def exists(self, key: str) -> bool:
        from app.modules.documents.models import StoredObject

        return await self.session.get(StoredObject, key) is not None


_storage: StorageBackend | None = None


def get_storage(
    settings: Settings | None = None, session: AsyncSession | None = None
) -> StorageBackend:
    """Storage backend for the configured mode.

    S3 and memory backends are process-wide singletons; the database backend is bound to the
    caller's session. Tests install ``MemoryStorage`` via ``set_storage``.
    """
    global _storage  # noqa: PLW0603
    if _storage is not None:
        return _storage
    settings = settings or get_settings()
    if settings.storage_backend == "database":
        if session is None:
            raise RuntimeError("STORAGE_BACKEND=database needs a database session")
        return DatabaseStorage(session)
    _storage = MemoryStorage() if settings.is_test else S3Storage(settings)
    return _storage


def set_storage(backend: StorageBackend | None) -> None:
    global _storage  # noqa: PLW0603
    _storage = backend

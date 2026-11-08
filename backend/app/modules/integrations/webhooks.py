"""Signed outbound webhooks with recorded delivery attempts and retries."""

from __future__ import annotations

import hashlib
import hmac
import json
import logging
import uuid
from collections.abc import Callable
from datetime import timedelta
from typing import Any

import httpx
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import get_settings
from app.core.time import utcnow
from app.modules.audit.events import AuditEntity, AuditEvent
from app.modules.audit.service import AuditService
from app.modules.integrations.crypto import decrypt_secret
from app.modules.integrations.models import (
    DeliveryStatus,
    Integration,
    IntegrationKind,
    WebhookDelivery,
)
from app.workers.dispatch import dispatch_webhook_delivery

logger = logging.getLogger(__name__)

SIGNATURE_HEADER = "X-OpsFlow-Signature"
TIMESTAMP_HEADER = "X-OpsFlow-Timestamp"
EVENT_HEADER = "X-OpsFlow-Event"
DELIVERY_HEADER = "X-OpsFlow-Delivery"
DELIVERY_TIMEOUT_SECONDS = 10.0
SIGNATURE_TOLERANCE_SECONDS = 300
BACKOFF_BASE_SECONDS = 30

_client_factory: Callable[[], httpx.AsyncClient] | None = None


def set_http_client_factory(factory: Callable[[], httpx.AsyncClient] | None) -> None:
    """Tests inject a client with a mock transport; production uses a real one per delivery."""
    global _client_factory  # noqa: PLW0603
    _client_factory = factory


def _http_client() -> httpx.AsyncClient:
    if _client_factory is not None:
        return _client_factory()
    return httpx.AsyncClient(timeout=DELIVERY_TIMEOUT_SECONDS, follow_redirects=False)


def sign_payload(secret: str, timestamp: int, body: bytes) -> str:
    digest = hmac.new(secret.encode(), f"{timestamp}.".encode() + body, hashlib.sha256).hexdigest()
    return f"t={timestamp},v1={digest}"


def verify_signature(
    secret: str, header: str | None, body: bytes, *, now: int | None = None
) -> bool:
    """Validate an inbound signature of the same shape we send (t=…,v1=…)."""
    if not header:
        return False
    parts = dict(p.split("=", 1) for p in header.split(",") if "=" in p)
    try:
        timestamp = int(parts.get("t", ""))
    except ValueError:
        return False
    now = now if now is not None else int(utcnow().timestamp())
    if abs(now - timestamp) > SIGNATURE_TOLERANCE_SECONDS:
        return False
    expected = hmac.new(
        secret.encode(), f"{timestamp}.".encode() + body, hashlib.sha256
    ).hexdigest()
    return hmac.compare_digest(expected, parts.get("v1", ""))


def canonical_body(delivery: WebhookDelivery) -> bytes:
    return json.dumps(
        {
            "id": str(delivery.id),
            "event": delivery.event_type,
            "event_id": delivery.event_id,
            "created_at": delivery.created_at.isoformat()
            if delivery.created_at
            else utcnow().isoformat(),
            "data": delivery.payload,
        },
        separators=(",", ":"),
        sort_keys=True,
        default=str,
    ).encode()


async def emit_event(
    session: AsyncSession,
    organization_id: uuid.UUID,
    event_type: str,
    payload: dict[str, Any],
    *,
    dedupe: str | None = None,
) -> list[WebhookDelivery]:
    """Create one delivery per subscribed webhook (idempotent per ``dedupe``) and schedule them."""
    integrations = (
        (
            await session.execute(
                select(Integration).where(
                    Integration.organization_id == organization_id,
                    Integration.kind == IntegrationKind.WEBHOOK,
                    Integration.is_enabled.is_(True),
                )
            )
        )
        .scalars()
        .all()
    )
    created: list[WebhookDelivery] = []
    event_id = dedupe or f"{event_type}:{uuid.uuid4().hex}"
    for integration in integrations:
        if event_type not in (integration.config.get("events") or []):
            continue
        exists = (
            await session.execute(
                select(WebhookDelivery.id).where(
                    WebhookDelivery.integration_id == integration.id,
                    WebhookDelivery.event_id == event_id,
                )
            )
        ).scalar_one_or_none()
        if exists is not None:
            continue
        delivery = WebhookDelivery(
            organization_id=organization_id,
            integration_id=integration.id,
            event_type=event_type,
            event_id=event_id,
            payload=payload,
            status=DeliveryStatus.PENDING,
            next_attempt_at=utcnow(),
        )
        session.add(delivery)
        created.append(delivery)
    if created:
        await session.flush()
        for delivery in created:
            await dispatch_webhook_delivery(session, delivery.id)
    return created


async def attempt_delivery(session: AsyncSession, delivery_id: uuid.UUID) -> WebhookDelivery | None:
    delivery = (
        await session.execute(
            select(WebhookDelivery).where(WebhookDelivery.id == delivery_id).with_for_update()
        )
    ).scalar_one_or_none()
    if delivery is None:
        return None
    if delivery.status in (DeliveryStatus.DELIVERED, DeliveryStatus.FAILED):
        return delivery
    integration = await session.get(Integration, delivery.integration_id)
    if integration is None or not integration.is_enabled:
        delivery.status = DeliveryStatus.FAILED
        delivery.error = "integration disabled or deleted"
        await session.commit()
        return delivery

    body = canonical_body(delivery)
    timestamp = int(utcnow().timestamp())
    headers = {
        "Content-Type": "application/json",
        "User-Agent": "OpsFlow-Webhooks/1.0",
        EVENT_HEADER: delivery.event_type,
        DELIVERY_HEADER: str(delivery.id),
        TIMESTAMP_HEADER: str(timestamp),
    }
    if integration.secret_encrypted:
        headers[SIGNATURE_HEADER] = sign_payload(
            decrypt_secret(integration.secret_encrypted), timestamp, body
        )

    delivery.attempts += 1
    delivery.last_attempt_at = utcnow()
    audit = AuditService(session)
    url = str(integration.config.get("url"))
    try:
        async with _http_client() as client:
            response = await client.post(url, content=body, headers=headers)
        delivery.response_status = response.status_code
        delivery.response_body = response.text[:2000]
        ok = 200 <= response.status_code < 300
        error = None if ok else f"HTTP {response.status_code}"
    except httpx.HTTPError as exc:
        ok = False
        error = f"{exc.__class__.__name__}: {exc}"[:500]
        delivery.response_status = None

    if ok:
        delivery.status = DeliveryStatus.DELIVERED
        delivery.delivered_at = utcnow()
        delivery.error = None
        delivery.next_attempt_at = None
        await audit.record(
            event_type=AuditEvent.WEBHOOK_DELIVERED,
            entity_type=AuditEntity.WEBHOOK_DELIVERY,
            entity_id=delivery.id,
            organization_id=delivery.organization_id,
            details={
                "integration": integration.name,
                "event": delivery.event_type,
                "attempts": delivery.attempts,
            },
        )
    else:
        delivery.error = error
        if delivery.attempts >= delivery.max_attempts:
            delivery.status = DeliveryStatus.FAILED
            delivery.next_attempt_at = None
        else:
            delivery.status = DeliveryStatus.RETRYING
            delivery.next_attempt_at = utcnow() + timedelta(
                seconds=BACKOFF_BASE_SECONDS * (2 ** (delivery.attempts - 1))
            )
        await audit.record(
            event_type=AuditEvent.WEBHOOK_DELIVERY_FAILED,
            entity_type=AuditEntity.WEBHOOK_DELIVERY,
            entity_id=delivery.id,
            organization_id=delivery.organization_id,
            details={
                "integration": integration.name,
                "event": delivery.event_type,
                "attempts": delivery.attempts,
                "error": error,
                "final": delivery.status == DeliveryStatus.FAILED,
            },
        )
    await session.commit()
    return delivery


def retry_delay_seconds(delivery: WebhookDelivery) -> int:
    """Seconds until ``next_attempt_at`` (for Celery countdowns)."""
    if delivery.next_attempt_at is None:
        return 0
    return max(0, int((delivery.next_attempt_at - utcnow()).total_seconds()))


def settings_frontend_url() -> str:
    return get_settings().frontend_url

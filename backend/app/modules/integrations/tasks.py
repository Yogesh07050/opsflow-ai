"""Celery entry points for webhook delivery (with scheduled retries) and a periodic sweeper."""

from __future__ import annotations

import logging
import uuid

from celery import shared_task
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.time import utcnow
from app.modules.integrations.models import DeliveryStatus, WebhookDelivery
from app.modules.integrations.webhooks import attempt_delivery, retry_delay_seconds
from app.workers.runtime import run_async

logger = logging.getLogger(__name__)


@shared_task(name="integrations.deliver_webhook", bind=True, max_retries=8, acks_late=True)
def deliver_webhook_task(self, delivery_id: str) -> dict[str, str]:  # type: ignore[no-untyped-def]
    async def _run(session: AsyncSession) -> tuple[str, int]:
        delivery = await attempt_delivery(session, uuid.UUID(delivery_id))
        if delivery is None:
            return "missing", 3
        return delivery.status.value, retry_delay_seconds(delivery)

    status, delay = run_async(_run)
    if status == "missing" and self.request.retries < self.max_retries:
        raise self.retry(countdown=delay)
    if status == DeliveryStatus.RETRYING.value and self.request.retries < self.max_retries:
        logger.warning("Webhook delivery %s will be retried in %ss", delivery_id, delay)
        raise self.retry(countdown=max(delay, 1))
    return {"delivery_id": delivery_id, "status": status}


@shared_task(name="integrations.sweep_deliveries")
def sweep_deliveries_task() -> dict[str, int]:
    """Safety net: re-queue deliveries whose retry time has passed (e.g. after a worker restart)."""

    async def _run(session: AsyncSession) -> int:
        due = (
            (
                await session.execute(
                    select(WebhookDelivery.id).where(
                        WebhookDelivery.status.in_(
                            [DeliveryStatus.PENDING, DeliveryStatus.RETRYING]
                        ),
                        WebhookDelivery.next_attempt_at.is_not(None),
                        WebhookDelivery.next_attempt_at <= utcnow(),
                    )
                )
            )
            .scalars()
            .all()
        )
        for delivery_id in due:
            deliver_webhook_task.delay(str(delivery_id))
        return len(due)

    return {"requeued": run_async(_run)}

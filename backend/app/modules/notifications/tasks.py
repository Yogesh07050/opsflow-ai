"""Celery entry point for notification e-mails."""

from __future__ import annotations

import logging
import uuid

from celery import shared_task
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.notifications.email import deliver_notification_email
from app.workers.runtime import run_async

logger = logging.getLogger(__name__)


@shared_task(name="notifications.send_email", bind=True, max_retries=5, acks_late=True)
def send_notification_email_task(self, notification_id: str) -> dict[str, str]:  # type: ignore[no-untyped-def]
    async def _run(session: AsyncSession) -> dict[str, str]:
        notification = await deliver_notification_email(session, uuid.UUID(notification_id))
        if notification is None:
            return {"notification_id": notification_id, "status": "missing"}
        return {"notification_id": notification_id, "status": notification.email_status.value}

    result = run_async(_run)
    if result["status"] == "missing" and self.request.retries < self.max_retries:
        raise self.retry(countdown=3)  # row not committed yet when the task was enqueued
    if result["status"] == "failed" and self.request.retries < self.max_retries:
        countdown = 30 * (2**self.request.retries)
        logger.warning("Retrying e-mail for notification %s in %ss", notification_id, countdown)
        raise self.retry(countdown=countdown)
    return result

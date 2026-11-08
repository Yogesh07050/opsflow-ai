"""Hand work to Celery — or run it inline when configured (tests, demos without a worker).

Inline mode reuses the caller's session so the test-suite's per-test transaction stays intact.
Celery mode commits first so the worker can see the rows it will operate on.
"""

from __future__ import annotations

import logging
import uuid
from collections.abc import Callable
from typing import Any

from kombu.exceptions import OperationalError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import get_settings
from app.core.exceptions import AppError

logger = logging.getLogger(__name__)


class QueueUnavailableError(AppError):
    status_code = 503
    code = "queue_unavailable"


def _inline() -> bool:
    settings = get_settings()
    return settings.is_test or settings.tasks_inline


def _enqueue(send: Callable[[], Any], *, what: str) -> None:
    """Publish to Celery with the application's broker configuration.

    ``shared_task`` binds to the *current* Celery app; importing ``app.workers.celery_app`` here
    guarantees that is ours (Redis broker from settings) rather than Celery's default (AMQP on
    localhost). A broker outage becomes a clear 503 instead of an opaque 500.
    """
    from app.workers import celery_app  # noqa: F401 - configures and selects the current app

    try:
        send()
    except OperationalError as exc:
        logger.error("Could not enqueue %s: %s", what, exc)
        raise QueueUnavailableError(
            "The background queue is unavailable; please try again shortly"
        ) from exc


async def dispatch_document_processing(
    session: AsyncSession, document_id: uuid.UUID, *, force: bool = False
) -> None:
    if _inline():
        from app.core.exceptions import AppError
        from app.modules.documents.processing import DocumentProcessor

        try:
            await DocumentProcessor(session).process(document_id, force=force)
        except AppError as exc:  # the document carries the failure; the upload itself succeeded
            logger.warning("Inline document processing failed for %s: %s", document_id, exc.message)
        return
    await session.commit()
    from app.modules.documents.tasks import process_document_task

    _enqueue(
        lambda: process_document_task.delay(str(document_id), force), what="document processing"
    )


async def dispatch_execution(session: AsyncSession, execution_id: uuid.UUID) -> None:
    if _inline():
        from app.modules.workflows.engine import WorkflowEngine, WorkflowStepError

        try:
            await WorkflowEngine(session).run(execution_id)
        except (
            WorkflowStepError
        ) as exc:  # already recorded on the execution/request; the caller moves on
            logger.warning("Inline workflow execution %s failed: %s", execution_id, exc.message)
        return
    await session.commit()
    from app.modules.workflows.tasks import run_execution_task

    _enqueue(lambda: run_execution_task.delay(str(execution_id)), what="workflow execution")


async def dispatch_notification_email(session: AsyncSession, notification_id: uuid.UUID) -> None:
    """Called mid-transaction: no commit here; the worker retries if the row is not visible yet."""
    if _inline():
        from app.modules.notifications.email import deliver_notification_email

        await deliver_notification_email(session, notification_id)
        return
    from app.modules.notifications.tasks import send_notification_email_task

    _enqueue(
        lambda: send_notification_email_task.apply_async(args=[str(notification_id)], countdown=2),
        what="notification e-mail",
    )


async def dispatch_webhook_delivery(session: AsyncSession, delivery_id: uuid.UUID) -> None:
    """Called mid-transaction: no commit here; the worker retries if the row is not visible yet."""
    if _inline():
        from app.modules.integrations.webhooks import attempt_delivery

        await attempt_delivery(session, delivery_id)
        return
    from app.modules.integrations.tasks import deliver_webhook_task

    _enqueue(
        lambda: deliver_webhook_task.apply_async(args=[str(delivery_id)], countdown=2),
        what="webhook delivery",
    )

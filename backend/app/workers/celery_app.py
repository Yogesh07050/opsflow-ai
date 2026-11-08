"""Celery application. Tasks live in ``app.workers.tasks`` and are auto-discovered."""

from __future__ import annotations

from celery import Celery

import app.database.registry  # noqa: F401  - every ORM model must be known before mappers configure
from app.core.config import get_settings
from app.core.logging import configure_logging

settings = get_settings()
configure_logging(settings)

celery_app = Celery(
    "opsflow",
    broker=settings.celery_broker_dsn,
    backend=settings.celery_result_backend_dsn,
)

celery_app.conf.update(
    task_serializer="json",
    result_serializer="json",
    accept_content=["json"],
    timezone="UTC",
    enable_utc=True,
    # Reliability: a task is acknowledged only after it finishes, and a task whose
    # worker dies is re-queued. Tasks must therefore be idempotent (Phase 3 adds
    # idempotency keys for every state-changing step).
    task_acks_late=True,
    task_reject_on_worker_lost=True,
    worker_prefetch_multiplier=1,
    task_track_started=True,
    task_time_limit=15 * 60,
    task_soft_time_limit=14 * 60,
    result_expires=24 * 60 * 60,
    broker_connection_retry_on_startup=True,
    task_default_queue="default",
    task_routes={
        "documents.*": {"queue": "documents"},
        "ai.*": {"queue": "ai"},
        "workflows.*": {"queue": "workflows"},
        "notifications.*": {"queue": "notifications"},
        "integrations.*": {"queue": "integrations"},
    },
    # Run tasks inline when the test-suite asks for it.
    task_always_eager=settings.is_test,
    task_eager_propagates=settings.is_test,
    beat_schedule={
        # Safety net for webhook retries that were scheduled on a worker that has since restarted.
        "sweep-webhook-deliveries": {"task": "integrations.sweep_deliveries", "schedule": 60.0},
    },
)

celery_app.autodiscover_tasks(
    [
        "app.workers.tasks",
        "app.modules.documents",
        "app.modules.workflows",
        "app.modules.notifications",
        "app.modules.integrations",
    ],
    force=True,
)

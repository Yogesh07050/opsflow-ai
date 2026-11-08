"""Celery entry points for workflow executions."""

from __future__ import annotations

import logging
import uuid

from celery import shared_task
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import NotFoundError
from app.modules.workflows.engine import WorkflowEngine, WorkflowStepError
from app.workers.runtime import run_async

logger = logging.getLogger(__name__)


@shared_task(name="workflows.run_execution", bind=True, max_retries=3, acks_late=True)
def run_execution_task(self, execution_id: str) -> dict[str, str]:  # type: ignore[no-untyped-def]
    """Run (or resume) an execution. Transient step failures are retried from the failed step."""

    async def _run(session: AsyncSession) -> dict[str, str]:
        execution = await WorkflowEngine(session).run(uuid.UUID(execution_id))
        return {"execution_id": execution_id, "status": execution.status.value}

    async def _retry(session: AsyncSession) -> dict[str, str]:
        engine = WorkflowEngine(session)
        await engine.retry(uuid.UUID(execution_id), actor_user_id=None)
        return {"execution_id": execution_id, "status": "retrying"}

    try:
        return run_async(_run)
    except NotFoundError as exc:
        # The producing transaction may not be visible yet right after enqueueing.
        if self.request.retries < self.max_retries:
            raise self.retry(exc=exc, countdown=3) from exc
        raise
    except WorkflowStepError as exc:
        if exc.retryable and self.request.retries < self.max_retries:
            countdown = 20 * (2**self.request.retries)
            logger.warning("Retrying execution %s in %ss: %s", execution_id, countdown, exc.message)
            run_async(_retry)  # resets the failed step; the next run continues from it
            raise self.retry(exc=exc, countdown=countdown) from exc
        logger.error("Execution %s failed permanently: %s", execution_id, exc.message)
        return {"execution_id": execution_id, "status": "failed", "error": exc.message}

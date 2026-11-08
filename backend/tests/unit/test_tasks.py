"""Celery task wrappers: transient failures are retried, permanent ones are reported.

The tasks are invoked directly (no broker). In that mode Celery's ``Task.retry`` re-raises the
original exception (or ``Retry``) instead of re-queueing, which is exactly the signal we assert on.
"""

from __future__ import annotations

import uuid
from collections.abc import Callable
from typing import Any

import pytest
from celery.exceptions import Retry

from app.modules.documents import tasks as document_tasks
from app.modules.documents.processing import DocumentProcessingError
from app.modules.integrations import tasks as integration_tasks
from app.modules.notifications import tasks as notification_tasks
from app.modules.workflows import tasks as workflow_tasks
from app.modules.workflows.engine import WorkflowStepError


def _raise(exc: Exception) -> Callable[[Any], Any]:
    def runner(_fn: Any) -> Any:
        raise exc

    return runner


def test_document_task_retries_transient_failures_only(monkeypatch: pytest.MonkeyPatch) -> None:
    document_id = str(uuid.uuid4())
    monkeypatch.setattr(
        document_tasks, "run_async", _raise(DocumentProcessingError("provider 503", retryable=True))
    )
    with pytest.raises(
        DocumentProcessingError
    ):  # retry() requested → re-raised when called directly
        document_tasks.process_document_task(document_id)

    monkeypatch.setattr(
        document_tasks, "run_async", _raise(DocumentProcessingError("corrupt pdf", retryable=False))
    )
    result = document_tasks.process_document_task(document_id)
    assert result == {"document_id": document_id, "status": "failed", "error": "corrupt pdf"}

    monkeypatch.setattr(
        document_tasks, "run_async", lambda fn: {"document_id": document_id, "status": "PROCESSED"}
    )
    assert document_tasks.process_document_task(document_id)["status"] == "PROCESSED"


def test_workflow_task_resets_the_failed_step_before_retrying(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    execution_id = str(uuid.uuid4())
    calls: list[str] = []

    def runner(fn: Any) -> Any:
        calls.append(fn.__name__)
        if fn.__name__ == "_run":
            raise WorkflowStepError("ai provider timeout", retryable=True)
        return {"execution_id": execution_id, "status": "retrying"}

    monkeypatch.setattr(workflow_tasks, "run_async", runner)
    with pytest.raises(WorkflowStepError):
        workflow_tasks.run_execution_task(execution_id)
    assert calls == ["_run", "_retry"]  # the failed step is reset so the next attempt resumes there

    monkeypatch.setattr(
        workflow_tasks, "run_async", _raise(WorkflowStepError("validation bug", retryable=False))
    )
    result = workflow_tasks.run_execution_task(execution_id)
    assert result["status"] == "failed"
    assert result["error"] == "validation bug"


def test_webhook_task_follows_the_delivery_schedule(monkeypatch: pytest.MonkeyPatch) -> None:
    delivery_id = str(uuid.uuid4())
    monkeypatch.setattr(integration_tasks, "run_async", lambda fn: ("RETRYING", 30))
    with pytest.raises(Retry):
        integration_tasks.deliver_webhook_task(delivery_id)

    monkeypatch.setattr(integration_tasks, "run_async", lambda fn: ("missing", 3))
    with pytest.raises(Retry):  # row not visible yet → short retry
        integration_tasks.deliver_webhook_task(delivery_id)

    monkeypatch.setattr(integration_tasks, "run_async", lambda fn: ("DELIVERED", 0))
    assert integration_tasks.deliver_webhook_task(delivery_id) == {
        "delivery_id": delivery_id,
        "status": "DELIVERED",
    }

    monkeypatch.setattr(integration_tasks, "run_async", lambda fn: ("FAILED", 0))
    assert (
        integration_tasks.deliver_webhook_task(delivery_id)["status"] == "FAILED"
    )  # exhausted: no retry


def test_email_task_retries_failed_sends_with_backoff(monkeypatch: pytest.MonkeyPatch) -> None:
    notification_id = str(uuid.uuid4())
    monkeypatch.setattr(
        notification_tasks,
        "run_async",
        lambda fn: {"notification_id": notification_id, "status": "failed"},
    )
    with pytest.raises(Retry):
        notification_tasks.send_notification_email_task(notification_id)

    monkeypatch.setattr(
        notification_tasks,
        "run_async",
        lambda fn: {"notification_id": notification_id, "status": "missing"},
    )
    with pytest.raises(Retry):
        notification_tasks.send_notification_email_task(notification_id)

    for final in ("sent", "skipped"):
        monkeypatch.setattr(
            notification_tasks,
            "run_async",
            lambda fn, final=final: {"notification_id": notification_id, "status": final},
        )
        assert notification_tasks.send_notification_email_task(notification_id)["status"] == final

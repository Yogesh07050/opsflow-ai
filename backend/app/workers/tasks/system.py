"""Operational tasks used by health checks and smoke tests."""

from __future__ import annotations

from celery import shared_task

from app.core.time import utcnow


@shared_task(name="system.ping")
def ping() -> dict[str, str]:
    return {"status": "ok", "time": utcnow().isoformat()}

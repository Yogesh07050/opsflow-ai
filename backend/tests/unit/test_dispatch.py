"""Celery dispatch publishes through the application's broker, never Celery's default."""

from __future__ import annotations

import pytest
from celery import current_app
from kombu.exceptions import OperationalError

from app.core.config import get_settings
from app.workers import dispatch


def test_enqueue_uses_the_configured_redis_broker() -> None:
    seen: dict[str, str] = {}

    def send() -> None:
        seen["broker"] = str(current_app.conf.broker_url)

    dispatch._enqueue(send, what="test")
    assert seen["broker"] == get_settings().celery_broker_dsn
    assert seen["broker"].startswith("redis")


def test_broker_outage_becomes_a_503() -> None:
    def send() -> None:
        raise OperationalError("connection refused")

    with pytest.raises(dispatch.QueueUnavailableError) as exc_info:
        dispatch._enqueue(send, what="test")
    assert exc_info.value.status_code == 503
    assert exc_info.value.code == "queue_unavailable"

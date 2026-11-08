"""Logging configuration with request-id correlation."""

from __future__ import annotations

import logging
import sys

from app.core.config import Settings
from app.core.request_context import get_request_id


class RequestIdFilter(logging.Filter):
    def filter(self, record: logging.LogRecord) -> bool:
        record.request_id = get_request_id() or "-"
        return True


_FORMAT = "%(asctime)s %(levelname)-8s [%(request_id)s] %(name)s: %(message)s"


def configure_logging(settings: Settings) -> None:
    root = logging.getLogger()
    if getattr(root, "_opsflow_configured", False):
        return

    handler = logging.StreamHandler(sys.stdout)
    handler.setFormatter(logging.Formatter(_FORMAT))
    handler.addFilter(RequestIdFilter())

    root.handlers.clear()
    root.addHandler(handler)
    root.setLevel(settings.log_level.upper())

    # Quieten chatty libraries unless debugging.
    for noisy in ("uvicorn.access", "sqlalchemy.engine", "httpx", "celery"):
        logging.getLogger(noisy).setLevel(logging.DEBUG if settings.debug else logging.WARNING)

    root._opsflow_configured = True  # type: ignore[attr-defined]

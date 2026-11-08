"""Errors raised by the AI layer. All map onto the shared JSON error envelope."""

from __future__ import annotations

from typing import Any

from fastapi import status

from app.core.exceptions import AppError


class AIError(AppError):
    status_code = status.HTTP_502_BAD_GATEWAY
    code = "ai_error"
    retryable: bool = False


class AINotConfiguredError(AIError):
    status_code = status.HTTP_503_SERVICE_UNAVAILABLE
    code = "ai_not_configured"


class AIProviderError(AIError):
    """The provider answered with an error (or the transport failed)."""

    code = "ai_provider_error"

    def __init__(
        self,
        message: str,
        *,
        upstream_status: int | None = None,
        retryable: bool = False,
        retry_after: float | None = None,
        details: Any | None = None,
    ) -> None:
        super().__init__(message, details=details)
        self.upstream_status = upstream_status
        self.retryable = retryable
        # Seconds the provider asked us to wait (Retry-After header or "try again in Xs" text).
        self.retry_after = retry_after

    @property
    def is_rate_limit(self) -> bool:
        return self.upstream_status == 429


class AITimeoutError(AIError):
    status_code = status.HTTP_504_GATEWAY_TIMEOUT
    code = "ai_timeout"
    retryable = True


class AIResponseInvalidError(AIError):
    """The model answered, but not with data matching the requested schema."""

    code = "ai_response_invalid"

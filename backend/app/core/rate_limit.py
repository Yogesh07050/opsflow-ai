"""Request rate limiting for the credential endpoints.

Fixed-window counters keyed by client IP (and by account for logins). Redis is the shared
store in production; tests and single-process demos use an in-memory backend. If Redis is
unreachable the limiter fails open and logs a warning: an outage of the cache must not lock
every user out, and brute force protection is defence in depth, not the only control
(Argon2id hashing, generic error messages, audit events).
"""

from __future__ import annotations

import logging
import time
from collections.abc import Awaitable, Callable
from typing import Any, Protocol

import redis.asyncio as aioredis
from fastapi import Depends, Request, status
from pydantic import BaseModel, ValidationError

from app.api.deps import RequestMetaDep, SettingsDep
from app.core.config import Settings
from app.core.exceptions import AppError

logger = logging.getLogger(__name__)


class RateLimitError(AppError):
    status_code = status.HTTP_429_TOO_MANY_REQUESTS
    code = "rate_limited"

    def __init__(self, retry_after: int) -> None:
        super().__init__(
            "Too many attempts. Please wait a moment and try again.",
            details={"retry_after_seconds": retry_after},
            headers={"Retry-After": str(max(1, retry_after))},
        )


class RateLimitBackend(Protocol):
    async def hit(self, key: str, window_seconds: int) -> tuple[int, int]:
        """Increment ``key`` inside its window; return (count, seconds until the window resets)."""


class MemoryRateLimitBackend:
    def __init__(self) -> None:
        self._buckets: dict[str, tuple[int, float]] = {}

    async def hit(self, key: str, window_seconds: int) -> tuple[int, int]:
        now = time.monotonic()
        count, expires_at = self._buckets.get(key, (0, 0.0))
        if expires_at <= now:
            count, expires_at = 0, now + window_seconds
        count += 1
        self._buckets[key] = (count, expires_at)
        return count, max(1, int(expires_at - now + 0.999))

    def reset(self) -> None:
        self._buckets.clear()


class RedisRateLimitBackend:
    def __init__(self, url: str) -> None:
        self._client = aioredis.from_url(  # type: ignore[no-untyped-call]
            url, socket_connect_timeout=1, socket_timeout=1
        )

    async def hit(self, key: str, window_seconds: int) -> tuple[int, int]:
        redis_key = f"ratelimit:{key}"
        async with self._client.pipeline(transaction=True) as pipe:
            pipe.incr(redis_key)
            pipe.expire(redis_key, window_seconds, nx=True)
            pipe.ttl(redis_key)
            count, _, ttl = await pipe.execute()
        return int(count), int(ttl) if int(ttl) > 0 else window_seconds


_backend_override: RateLimitBackend | None = None
_redis_backend: RedisRateLimitBackend | None = None


def set_rate_limit_backend(backend: RateLimitBackend | None) -> None:
    """Tests inject an in-memory backend; ``None`` restores the default resolution."""
    global _backend_override  # noqa: PLW0603
    _backend_override = backend


def get_rate_limit_backend(settings: Settings) -> RateLimitBackend:
    global _redis_backend  # noqa: PLW0603
    if _backend_override is not None:
        return _backend_override
    if settings.is_test:
        memory = MemoryRateLimitBackend()
        set_rate_limit_backend(memory)
        return memory
    if _redis_backend is None:
        _redis_backend = RedisRateLimitBackend(settings.redis_dsn)
    return _redis_backend


class _EmailOnly(BaseModel):
    email: str


async def _account_key(request: Request) -> str | None:
    """Lower-cased e-mail from a JSON body, if there is one (login / register)."""
    try:
        payload = await request.json()
    except Exception:
        return None
    try:
        return _EmailOnly.model_validate(payload).email.strip().lower()[:254]
    except ValidationError:
        return None


def rate_limited(
    scope: str, *, per_ip: str, per_account: str | None = None
) -> Callable[..., Awaitable[None]]:
    """Dependency factory. ``per_ip`` / ``per_account`` name the Settings fields holding
    ``(limit, window_seconds)`` so thresholds stay configurable, never hard-coded."""

    async def dependency(request: Request, meta: RequestMetaDep, settings: SettingsDep) -> None:
        if not settings.rate_limit_enabled:
            return
        backend = get_rate_limit_backend(settings)
        checks: list[tuple[str, int, int]] = []
        ip_limit, ip_window = getattr(settings, per_ip)
        checks.append((f"{scope}:ip:{meta.ip_address or 'unknown'}", ip_limit, ip_window))
        if per_account:
            account = await _account_key(request)
            if account:
                acc_limit, acc_window = getattr(settings, per_account)
                checks.append((f"{scope}:account:{account}", acc_limit, acc_window))
        for key, limit, window in checks:
            try:
                count, retry_after = await backend.hit(key, window)
            except Exception as exc:
                logger.warning("Rate limiter unavailable (%s); allowing request", exc)
                return
            if count > limit:
                logger.info("Rate limit hit for %s (%s/%s)", key, count, limit)
                raise RateLimitError(retry_after)

    return dependency


def RateLimit(scope: str, *, per_ip: str, per_account: str | None = None) -> Any:  # noqa: N802
    """``Depends`` wrapper so routers can declare ``dependencies=[RateLimit(...)]``."""
    return Depends(rate_limited(scope, per_ip=per_ip, per_account=per_account))

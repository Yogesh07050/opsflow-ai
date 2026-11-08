"""Provider interface: a thin, typed wrapper over one chat-completion API."""

from __future__ import annotations

import asyncio
import re
from abc import ABC, abstractmethod
from collections.abc import Callable, Mapping, Sequence
from dataclasses import dataclass
from typing import Literal

import httpx

from app.modules.ai.schemas import TokenUsage

Role = Literal["system", "user", "assistant"]


@dataclass(frozen=True)
class ChatMessage:
    role: Role
    content: str


@dataclass(frozen=True)
class RawCompletion:
    text: str
    usage: TokenUsage
    model: str


class AIProvider(ABC):
    """One concrete LLM backend. Implementations must never log or echo the API key."""

    name: str
    model: str
    base_url: str | None

    @abstractmethod
    async def complete(
        self,
        messages: Sequence[ChatMessage],
        *,
        temperature: float,
        max_tokens: int,
        timeout: float,
        json_mode: bool = True,
    ) -> RawCompletion:
        """Return the model's text for ``messages``; raise ``AIError`` subclasses on failure."""

    async def aclose(self) -> None:  # pragma: no cover - trivial default
        return None


def snippet(text: str, limit: int = 300) -> str:
    """Shorten upstream error bodies for messages/logs."""
    text = " ".join(text.split())
    return text if len(text) <= limit else text[:limit] + "…"


_RETRY_HINT = re.compile(r"try again in\s*([0-9]+(?:\.[0-9]+)?)\s*(ms|s|m|h)?", re.IGNORECASE)


def retry_after_seconds(headers: Mapping[str, str], body: str) -> float | None:
    """How long the provider asked us to wait: ``Retry-After`` header, else the hint in the body."""
    raw = headers.get("retry-after") or headers.get("x-ratelimit-reset-tokens")
    if raw:
        try:
            value = float(raw.rstrip("s"))
            if value >= 0:
                return value
        except ValueError:
            pass
    match = _RETRY_HINT.search(body or "")
    if match:
        amount = float(match.group(1))
        unit = (match.group(2) or "s").lower()
        return amount * {"ms": 0.001, "s": 1, "m": 60, "h": 3600}[unit]
    return None


class LoopBoundClients:
    """One ``httpx.AsyncClient`` per running event loop.

    The API process has a single long-lived loop, so it keeps one pooled client. Celery runs every
    task in a fresh loop (``asyncio.run``); a pooled connection created under a previous, now closed
    loop raises ``RuntimeError: Event loop is closed`` when httpx tries to recycle it. Keying the
    client by loop (and dropping clients whose loop is closed) avoids that without giving up pooling.
    """

    def __init__(
        self,
        factory: Callable[[], httpx.AsyncClient] | None = None,
        *,
        fixed: httpx.AsyncClient | None = None,
    ) -> None:
        self._factory = factory or httpx.AsyncClient
        self._fixed = fixed  # injected by tests: always returned as-is
        self._clients: dict[int, tuple[asyncio.AbstractEventLoop, httpx.AsyncClient]] = {}

    def get(self) -> httpx.AsyncClient:
        if self._fixed is not None:
            return self._fixed
        loop = asyncio.get_running_loop()
        for key, (known_loop, _client) in list(self._clients.items()):
            if known_loop.is_closed():
                del self._clients[key]  # cannot be awaited any more; let GC drop it
        entry = self._clients.get(id(loop))
        if entry is None or entry[0] is not loop:
            entry = (loop, self._factory())
            self._clients[id(loop)] = entry
        return entry[1]

    async def aclose(self) -> None:
        if self._fixed is not None:
            await self._fixed.aclose()
            return
        loop = asyncio.get_running_loop()
        for key, (known_loop, client) in list(self._clients.items()):
            if known_loop is loop:
                await client.aclose()
                del self._clients[key]

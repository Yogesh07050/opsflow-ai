"""Anthropic Messages API provider."""

from __future__ import annotations

from collections.abc import Sequence
from typing import Any

import httpx

from app.modules.ai.exceptions import AIProviderError, AITimeoutError
from app.modules.ai.providers.base import (
    AIProvider,
    ChatMessage,
    LoopBoundClients,
    RawCompletion,
    retry_after_seconds,
    snippet,
)
from app.modules.ai.schemas import TokenUsage

_RETRYABLE_STATUSES = {408, 409, 429, 500, 502, 503, 504, 529}
_API_VERSION = "2023-06-01"


class AnthropicProvider(AIProvider):
    name = "anthropic"

    def __init__(
        self,
        *,
        api_key: str,
        model: str,
        base_url: str = "https://api.anthropic.com",
        client: httpx.AsyncClient | None = None,
    ) -> None:
        self.model = model
        self.base_url = base_url.rstrip("/")
        self._api_key = api_key
        self._clients = LoopBoundClients(fixed=client)

    async def aclose(self) -> None:
        await self._clients.aclose()

    async def complete(
        self,
        messages: Sequence[ChatMessage],
        *,
        temperature: float,
        max_tokens: int,
        timeout: float,
        json_mode: bool = True,
    ) -> RawCompletion:
        system = "\n\n".join(m.content for m in messages if m.role == "system")
        turns = [{"role": m.role, "content": m.content} for m in messages if m.role != "system"]
        payload: dict[str, Any] = {
            "model": self.model,
            "max_tokens": max_tokens,
            "temperature": temperature,
            "messages": turns,
        }
        if system:
            payload["system"] = system
        # json_mode: the Messages API has no JSON switch; the system prompt already demands JSON.

        try:
            response = await self._clients.get().post(
                f"{self.base_url}/v1/messages",
                json=payload,
                headers={
                    "x-api-key": self._api_key,
                    "anthropic-version": _API_VERSION,
                    "Accept": "application/json",
                },
                timeout=timeout,
            )
        except httpx.TimeoutException as exc:
            raise AITimeoutError(f"anthropic did not respond within {timeout:.0f}s") from exc
        except httpx.HTTPError as exc:
            raise AIProviderError(
                f"anthropic request failed: {exc.__class__.__name__}", retryable=True
            ) from exc

        if response.status_code >= 400:
            raise AIProviderError(
                f"anthropic returned HTTP {response.status_code}: {snippet(response.text)}",
                upstream_status=response.status_code,
                retryable=response.status_code in _RETRYABLE_STATUSES,
                retry_after=retry_after_seconds(response.headers, response.text),
            )

        try:
            data = response.json()
            blocks = data["content"]
        except (ValueError, KeyError, TypeError) as exc:
            raise AIProviderError(
                "anthropic returned an unexpected response shape",
                upstream_status=response.status_code,
            ) from exc

        text = "".join(
            b.get("text", "") for b in blocks if isinstance(b, dict) and b.get("type") == "text"
        )
        usage = data.get("usage") or {}
        return RawCompletion(
            text=text,
            usage=TokenUsage(
                input_tokens=int(usage.get("input_tokens") or 0),
                output_tokens=int(usage.get("output_tokens") or 0),
            ),
            model=str(data.get("model") or self.model),
        )

"""Chat-completions provider for OpenAI-compatible APIs (Groq, OpenAI, xAI)."""

from __future__ import annotations

import re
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

_RETRYABLE_STATUSES = {408, 409, 425, 429, 500, 502, 503, 504}
_REASONING_MODEL = re.compile(r"(gpt-oss|^o[1-9]|^gpt-5)", re.IGNORECASE)


class OpenAICompatibleProvider(AIProvider):
    def __init__(
        self,
        *,
        name: str,
        api_key: str,
        model: str,
        base_url: str,
        client: httpx.AsyncClient | None = None,
        reasoning_effort: str | None = None,
    ) -> None:
        self.name = name
        self.model = model
        self.base_url = base_url.rstrip("/")
        self._api_key = api_key
        self._clients = LoopBoundClients(fixed=client)
        # Reasoning models spend completion tokens on thinking; "low" keeps structured
        # extraction cheap and fast. Only sent to models that accept the parameter.
        self._reasoning_effort = reasoning_effort if _REASONING_MODEL.search(model) else None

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
        payload: dict[str, Any] = {
            "model": self.model,
            "messages": [{"role": m.role, "content": m.content} for m in messages],
            "temperature": temperature,
            "max_completion_tokens": max_tokens,
        }
        if json_mode:
            payload["response_format"] = {"type": "json_object"}
        if self._reasoning_effort:
            payload["reasoning_effort"] = self._reasoning_effort

        try:
            response = await self._clients.get().post(
                f"{self.base_url}/chat/completions",
                json=payload,
                headers={"Authorization": f"Bearer {self._api_key}", "Accept": "application/json"},
                timeout=timeout,
            )
        except httpx.TimeoutException as exc:
            raise AITimeoutError(f"{self.name} did not respond within {timeout:.0f}s") from exc
        except httpx.HTTPError as exc:
            raise AIProviderError(
                f"{self.name} request failed: {exc.__class__.__name__}", retryable=True
            ) from exc

        if response.status_code >= 400:
            raise AIProviderError(
                f"{self.name} returned HTTP {response.status_code}: {snippet(response.text)}",
                upstream_status=response.status_code,
                retryable=response.status_code in _RETRYABLE_STATUSES,
                retry_after=retry_after_seconds(response.headers, response.text),
            )

        try:
            data = response.json()
            message = data["choices"][0]["message"]
        except (ValueError, KeyError, IndexError, TypeError) as exc:
            raise AIProviderError(
                f"{self.name} returned an unexpected response shape",
                upstream_status=response.status_code,
            ) from exc

        content = message.get("content")
        if isinstance(content, list):  # some providers return content parts
            content = "".join(part.get("text", "") for part in content if isinstance(part, dict))
        usage = data.get("usage") or {}
        return RawCompletion(
            text=str(content or ""),
            usage=TokenUsage(
                input_tokens=int(usage.get("prompt_tokens") or 0),
                output_tokens=int(usage.get("completion_tokens") or 0),
            ),
            model=str(data.get("model") or self.model),
        )

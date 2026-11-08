"""Structured completions: prompt → provider → JSON → validated Pydantic model.

Handles timeouts, retries with exponential back-off for transient provider errors, one
"repair" round-trip when the model's JSON does not validate, and token/latency accounting.
Deterministic business decisions never happen here — this layer only produces proposals.
"""

from __future__ import annotations

import asyncio
import json
import logging
import re
import time
from collections.abc import Awaitable, Callable
from typing import Any

from pydantic import BaseModel, ValidationError

from app.core.config import Settings, get_settings
from app.modules.ai.exceptions import AIError, AIResponseInvalidError
from app.modules.ai.prompts import PROMPT_VERSION, repair_prompt, structured_output_system_prompt
from app.modules.ai.providers.base import AIProvider, ChatMessage
from app.modules.ai.schemas import StructuredResult, TokenUsage

logger = logging.getLogger(__name__)

_FENCE = re.compile(r"^\s*```(?:json)?\s*|\s*```\s*$", re.IGNORECASE)


def parse_json_object(text: str) -> dict[str, Any]:
    """Extract a JSON object from model output, tolerating code fences and surrounding prose."""
    cleaned = _FENCE.sub("", text).strip()
    candidates = [cleaned]
    start, end = cleaned.find("{"), cleaned.rfind("}")
    if start != -1 and end > start:
        candidates.append(cleaned[start : end + 1])
    for candidate in candidates:
        try:
            parsed = json.loads(candidate)
        except json.JSONDecodeError:
            continue
        if isinstance(parsed, dict):
            return parsed
    raise ValueError("The response did not contain a JSON object")


class StructuredCompletionService:
    def __init__(
        self,
        provider: AIProvider,
        settings: Settings | None = None,
        *,
        backoff_seconds: float = 0.5,
        sleep: Callable[[float], Awaitable[None]] = asyncio.sleep,
    ) -> None:
        self.provider = provider
        self.settings = settings or get_settings()
        self._backoff = backoff_seconds
        self._sleep = sleep

    async def complete[T: BaseModel](
        self,
        *,
        task: str,
        user_input: str,
        schema: type[T],
        temperature: float | None = None,
        max_tokens: int | None = None,
    ) -> StructuredResult[T]:
        messages: list[ChatMessage] = [
            ChatMessage(
                "system", structured_output_system_prompt(task, schema.model_json_schema())
            ),
            ChatMessage("user", user_input),
        ]
        temperature = self.settings.ai_temperature if temperature is None else temperature
        max_tokens = self.settings.ai_max_tokens if max_tokens is None else max_tokens
        max_retries = self.settings.ai_max_retries

        started = time.perf_counter()
        usage = TokenUsage()
        attempts = 0
        repaired = False

        while True:
            attempts += 1
            try:
                raw = await self.provider.complete(
                    messages,
                    temperature=temperature,
                    max_tokens=max_tokens,
                    timeout=self.settings.ai_timeout_seconds,
                )
            except AIError as exc:
                rate_limited = getattr(exc, "is_rate_limit", False)
                budget = self.settings.ai_rate_limit_max_retries if rate_limited else max_retries
                if exc.retryable and attempts <= budget:
                    delay = self._backoff * (2 ** (attempts - 1))
                    if rate_limited:
                        hinted = getattr(exc, "retry_after", None)
                        delay = max(delay, (hinted or 0) + 0.25)
                        delay = min(delay, self.settings.ai_rate_limit_max_wait_seconds)
                    logger.warning(
                        "ai.retry provider=%s attempt=%d delay=%.1fs reason=%s",
                        self.provider.name,
                        attempts,
                        delay,
                        exc.code if not rate_limited else "rate_limited",
                    )
                    await self._sleep(delay)
                    continue
                raise

            usage = usage + raw.usage
            try:
                data = schema.model_validate(parse_json_object(raw.text))
            except (ValueError, ValidationError) as exc:
                errors = str(exc)[:2000]
                if not repaired and attempts <= max_retries:
                    repaired = True
                    logger.warning("ai.repair provider=%s attempt=%d", self.provider.name, attempts)
                    messages = [
                        *messages,
                        ChatMessage("assistant", raw.text[:4000]),
                        ChatMessage("user", repair_prompt(errors)),
                    ]
                    continue
                raise AIResponseInvalidError(
                    "The AI response did not match the expected structure",
                    details={"errors": errors, "attempts": attempts},
                ) from exc

            latency_ms = int((time.perf_counter() - started) * 1000)
            logger.info(
                "ai.completion provider=%s model=%s attempts=%d input_tokens=%d output_tokens=%d "
                "latency_ms=%d prompt=%s schema=%s",
                self.provider.name,
                raw.model,
                attempts,
                usage.input_tokens,
                usage.output_tokens,
                latency_ms,
                PROMPT_VERSION,
                schema.__name__,
            )
            return StructuredResult[T](
                data=data,
                raw_text=raw.text,
                usage=usage,
                provider=self.provider.name,
                model=raw.model,
                latency_ms=latency_ms,
                attempts=attempts,
                prompt_version=PROMPT_VERSION,
            )

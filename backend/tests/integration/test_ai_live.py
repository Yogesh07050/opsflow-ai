"""Opt-in live check against the configured AI provider (spends real tokens).

AI_INTEGRATION=1 uv run pytest tests/integration -m integration_ai
"""

from __future__ import annotations

import os

import pytest

from app.core.config import get_settings
from app.modules.ai.providers import build_provider, provider_status
from app.modules.ai.schemas import PingReply
from app.modules.ai.services.completion import StructuredCompletionService

pytestmark = pytest.mark.integration_ai

_ENABLED = os.environ.get("AI_INTEGRATION") == "1"


@pytest.mark.skipif(not _ENABLED, reason="set AI_INTEGRATION=1 to call the real provider")
async def test_configured_provider_returns_valid_structured_json() -> None:
    settings = get_settings()
    status = provider_status(settings)
    assert status.configured, f"{status.provider} is selected but no API key is configured"

    provider = build_provider(settings)
    try:
        result = await StructuredCompletionService(provider, settings).complete(
            task="This is a connectivity check.",
            user_input='Reply with exactly this JSON object: {"message": "pong", "number": 42}',
            schema=PingReply,
            temperature=0.0,
            max_tokens=128,
        )
    finally:
        await provider.aclose()

    assert result.data.message.strip().lower() == "pong"
    assert result.data.number == 42
    assert result.usage.total_tokens > 0
    tokens = f"{result.usage.input_tokens}+{result.usage.output_tokens} tok"
    print(
        f"\n{result.provider}/{result.model}: {result.latency_ms} ms, "
        f"{result.attempts} attempt(s), {tokens}"
    )

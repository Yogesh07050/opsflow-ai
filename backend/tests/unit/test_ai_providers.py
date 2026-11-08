"""AI provider layer with a mocked HTTP transport — no network, no real keys."""

from __future__ import annotations

import json
from collections.abc import Callable

import httpx
import pytest
from pydantic import BaseModel

from app.core.config import get_settings
from app.modules.ai.exceptions import (
    AINotConfiguredError,
    AIProviderError,
    AIResponseInvalidError,
    AITimeoutError,
)
from app.modules.ai.providers import build_provider, provider_status
from app.modules.ai.providers.anthropic import AnthropicProvider
from app.modules.ai.providers.base import ChatMessage
from app.modules.ai.providers.openai_compatible import OpenAICompatibleProvider
from app.modules.ai.services.completion import StructuredCompletionService, parse_json_object

API_KEY = "test-key-should-never-leak"


class Invoice(BaseModel):
    vendor: str
    amount: float
    currency: str | None = None


def chat_response(
    content: str, *, status: int = 200, model: str = "openai/gpt-oss-120b"
) -> httpx.Response:
    return httpx.Response(
        status,
        json={
            "model": model,
            "choices": [{"message": {"role": "assistant", "content": content}}],
            "usage": {"prompt_tokens": 120, "completion_tokens": 30},
        },
    )


def make_provider(handler: Callable[[httpx.Request], httpx.Response]) -> OpenAICompatibleProvider:
    client = httpx.AsyncClient(transport=httpx.MockTransport(handler))
    return OpenAICompatibleProvider(
        name="groq",
        api_key=API_KEY,
        model="openai/gpt-oss-120b",
        base_url="https://api.groq.com/openai/v1",
        client=client,
    )


async def no_sleep(_: float) -> None:
    return None


def make_service(provider: OpenAICompatibleProvider) -> StructuredCompletionService:
    settings = get_settings().model_copy(update={"ai_max_retries": 2, "ai_timeout_seconds": 5})
    return StructuredCompletionService(provider, settings, backoff_seconds=0, sleep=no_sleep)


class TestOpenAICompatibleProvider:
    async def test_success_sends_bearer_json_mode_and_parses_usage(self) -> None:
        seen: dict[str, object] = {}

        def handler(request: httpx.Request) -> httpx.Response:
            seen["auth"] = request.headers.get("authorization")
            seen["url"] = str(request.url)
            seen["body"] = json.loads(request.content)
            return chat_response('{"vendor": "Nimbus Tech", "amount": 7200, "currency": "USD"}')

        result = await make_service(make_provider(handler)).complete(
            task="Extract the invoice.",
            user_input="Invoice from Nimbus Tech, total 7200 USD",
            schema=Invoice,
        )

        assert result.data == Invoice(vendor="Nimbus Tech", amount=7200, currency="USD")
        assert result.attempts == 1
        assert result.usage.input_tokens == 120 and result.usage.output_tokens == 30
        assert result.provider == "groq" and result.model == "openai/gpt-oss-120b"
        assert result.prompt_version == "structured-v1"
        assert seen["auth"] == f"Bearer {API_KEY}"
        assert seen["url"] == "https://api.groq.com/openai/v1/chat/completions"
        body = seen["body"]
        assert isinstance(body, dict)
        assert body["response_format"] == {"type": "json_object"}
        assert (
            body["messages"][0]["role"] == "system"
            and "JSON Schema" in body["messages"][0]["content"]
        )
        assert body["messages"][1] == {
            "role": "user",
            "content": "Invoice from Nimbus Tech, total 7200 USD",
        }

    async def test_retries_transient_errors_then_succeeds(self) -> None:
        calls = 0

        def handler(_: httpx.Request) -> httpx.Response:
            nonlocal calls
            calls += 1
            if calls == 1:
                return httpx.Response(429, json={"error": {"message": "rate limited"}})
            return chat_response('{"vendor": "A", "amount": 1}')

        result = await make_service(make_provider(handler)).complete(
            task="t", user_input="u", schema=Invoice
        )
        assert result.attempts == 2
        assert calls == 2

    async def test_gives_up_after_max_retries(self) -> None:
        calls = 0

        def handler(_: httpx.Request) -> httpx.Response:
            nonlocal calls
            calls += 1
            return httpx.Response(503, text="upstream unavailable")

        with pytest.raises(AIProviderError) as exc_info:
            await make_service(make_provider(handler)).complete(
                task="t", user_input="u", schema=Invoice
            )
        assert exc_info.value.upstream_status == 503
        assert calls == 3  # 1 + ai_max_retries

    async def test_non_retryable_error_is_raised_immediately_without_leaking_key(self) -> None:
        calls = 0

        def handler(_: httpx.Request) -> httpx.Response:
            nonlocal calls
            calls += 1
            return httpx.Response(401, json={"error": {"message": "invalid api key"}})

        with pytest.raises(AIProviderError) as exc_info:
            await make_service(make_provider(handler)).complete(
                task="t", user_input="u", schema=Invoice
            )
        assert calls == 1
        assert exc_info.value.retryable is False
        assert API_KEY not in str(exc_info.value)
        assert API_KEY not in json.dumps(exc_info.value.details or {})

    async def test_timeout_maps_to_ai_timeout_and_retries(self) -> None:
        calls = 0

        def handler(_: httpx.Request) -> httpx.Response:
            nonlocal calls
            calls += 1
            raise httpx.ReadTimeout("slow")

        with pytest.raises(AITimeoutError):
            await make_service(make_provider(handler)).complete(
                task="t", user_input="u", schema=Invoice
            )
        assert calls == 3

    async def test_invalid_json_triggers_one_repair_round_trip(self) -> None:
        bodies: list[dict[str, object]] = []

        def handler(request: httpx.Request) -> httpx.Response:
            bodies.append(json.loads(request.content))
            if len(bodies) == 1:
                return chat_response("Sure! Here you go: {vendor: Nimbus")
            return chat_response('```json\n{"vendor": "Nimbus", "amount": 10}\n```')

        result = await make_service(make_provider(handler)).complete(
            task="t", user_input="u", schema=Invoice
        )
        assert result.data.vendor == "Nimbus"
        assert result.attempts == 2
        assert len(bodies) == 2
        repair_messages = bodies[1]["messages"]
        assert isinstance(repair_messages, list) and len(repair_messages) == 4
        assert repair_messages[2]["role"] == "assistant"
        assert "did not validate" in repair_messages[3]["content"]
        # Token usage is accumulated across both calls.
        assert result.usage.input_tokens == 240

    async def test_schema_violation_after_repair_raises(self) -> None:
        def handler(_: httpx.Request) -> httpx.Response:
            return chat_response('{"vendor": "Nimbus"}')  # amount missing, twice

        with pytest.raises(AIResponseInvalidError) as exc_info:
            await make_service(make_provider(handler)).complete(
                task="t", user_input="u", schema=Invoice
            )
        assert exc_info.value.code == "ai_response_invalid"
        details = exc_info.value.details
        assert isinstance(details, dict) and details["attempts"] == 2

    async def test_unexpected_response_shape(self) -> None:
        def handler(_: httpx.Request) -> httpx.Response:
            return httpx.Response(200, json={"unexpected": True})

        provider = make_provider(handler)
        with pytest.raises(AIProviderError):
            await provider.complete(
                [ChatMessage("user", "hi")], temperature=0, max_tokens=10, timeout=5
            )


class TestAnthropicProvider:
    async def test_messages_api_mapping(self) -> None:
        seen: dict[str, object] = {}

        def handler(request: httpx.Request) -> httpx.Response:
            seen["headers"] = dict(request.headers)
            seen["url"] = str(request.url)
            seen["body"] = json.loads(request.content)
            return httpx.Response(
                200,
                json={
                    "model": "claude-sonnet-5-5",
                    "content": [{"type": "text", "text": '{"vendor": "Nimbus", "amount": 5}'}],
                    "usage": {"input_tokens": 50, "output_tokens": 12},
                },
            )

        provider = AnthropicProvider(
            api_key=API_KEY,
            model="claude-sonnet-5-5",
            client=httpx.AsyncClient(transport=httpx.MockTransport(handler)),
        )
        raw = await provider.complete(
            [ChatMessage("system", "Return JSON."), ChatMessage("user", "Invoice 5")],
            temperature=0.1,
            max_tokens=64,
            timeout=5,
        )
        assert raw.text == '{"vendor": "Nimbus", "amount": 5}'
        assert raw.usage.input_tokens == 50 and raw.usage.output_tokens == 12
        headers = seen["headers"]
        assert isinstance(headers, dict)
        assert headers["x-api-key"] == API_KEY and headers["anthropic-version"] == "2023-06-01"
        assert seen["url"] == "https://api.anthropic.com/v1/messages"
        body = seen["body"]
        assert isinstance(body, dict)
        assert body["system"] == "Return JSON."
        assert body["messages"] == [{"role": "user", "content": "Invoice 5"}]


class TestFactory:
    def test_groq_is_the_default_openai_compatible_provider(self) -> None:
        settings = get_settings().model_copy(update={"ai_provider": "groq", "groq_api_key": "k"})
        provider = build_provider(settings)
        assert isinstance(provider, OpenAICompatibleProvider)
        assert provider.name == "groq" and provider.base_url == "https://api.groq.com/openai/v1"

    def test_xai_and_openai_use_their_endpoints(self) -> None:
        xai = build_provider(
            get_settings().model_copy(update={"ai_provider": "xai", "xai_api_key": "k"})
        )
        openai = build_provider(
            get_settings().model_copy(update={"ai_provider": "openai", "openai_api_key": "k"})
        )
        assert xai.base_url == "https://api.x.ai/v1" and xai.name == "xai"
        assert openai.base_url == "https://api.openai.com/v1" and openai.name == "openai"

    def test_anthropic_provider(self) -> None:
        provider = build_provider(
            get_settings().model_copy(update={"ai_provider": "anthropic", "anthropic_api_key": "k"})
        )
        assert isinstance(provider, AnthropicProvider)

    def test_missing_key_is_a_configuration_error(self) -> None:
        settings = get_settings().model_copy(update={"ai_provider": "xai", "xai_api_key": None})
        with pytest.raises(AINotConfiguredError) as exc_info:
            build_provider(settings)
        assert "XAI_API_KEY" in str(exc_info.value)

    def test_status_never_contains_the_key(self) -> None:
        settings = get_settings().model_copy(
            update={"ai_provider": "groq", "groq_api_key": "super-secret"}
        )
        status = provider_status(settings)
        assert status.configured is True and status.provider == "groq"
        assert "super-secret" not in status.model_dump_json()


class TestParseJson:
    def test_accepts_fences_and_prose(self) -> None:
        assert parse_json_object('```json\n{"a": 1}\n```') == {"a": 1}
        assert parse_json_object('Here it is: {"a": {"b": 2}} thanks') == {"a": {"b": 2}}

    def test_rejects_non_objects(self) -> None:
        with pytest.raises(ValueError, match="JSON object"):
            parse_json_object("[1, 2, 3]")
        with pytest.raises(ValueError, match="JSON object"):
            parse_json_object("not json at all")


class TestRateLimits:
    async def test_retry_after_hint_is_honoured_and_budget_is_separate(self) -> None:
        """A 429 waits what the provider asked for and gets more attempts than other errors."""
        calls = 0
        sleeps: list[float] = []

        async def record_sleep(seconds: float) -> None:
            sleeps.append(seconds)

        def handler(_: httpx.Request) -> httpx.Response:
            nonlocal calls
            calls += 1
            if calls == 1:
                return httpx.Response(
                    429, headers={"Retry-After": "3"}, json={"error": {"message": "slow down"}}
                )
            if calls <= 4:  # beyond ai_max_retries (2), still within the rate-limit budget
                return httpx.Response(
                    429,
                    json={"error": {"message": "Rate limit reached … Please try again in 1.25s."}},
                )
            return chat_response('{"vendor": "A", "amount": 1}')

        settings = get_settings().model_copy(
            update={
                "ai_max_retries": 2,
                "ai_rate_limit_max_retries": 6,
                "ai_rate_limit_max_wait_seconds": 10.0,
            }
        )
        service = StructuredCompletionService(
            make_provider(handler), settings, backoff_seconds=0.5, sleep=record_sleep
        )
        result = await service.complete(task="t", user_input="u", schema=Invoice)
        assert result.attempts == 5
        assert sleeps[0] == pytest.approx(3.25)  # header wins over the 0.5 s backoff
        assert sleeps[1] == pytest.approx(1.5)  # body hint (1.25 s) + margin
        assert all(s <= 10.0 for s in sleeps)

    async def test_rate_limit_wait_is_capped(self) -> None:
        sleeps: list[float] = []

        async def record_sleep(seconds: float) -> None:
            sleeps.append(seconds)

        calls = 0

        def handler(_: httpx.Request) -> httpx.Response:
            nonlocal calls
            calls += 1
            if calls == 1:
                return httpx.Response(429, headers={"Retry-After": "600"}, text="busy")
            return chat_response('{"vendor": "A", "amount": 1}')

        settings = get_settings().model_copy(update={"ai_rate_limit_max_wait_seconds": 5.0})
        service = StructuredCompletionService(
            make_provider(handler), settings, backoff_seconds=0, sleep=record_sleep
        )
        await service.complete(task="t", user_input="u", schema=Invoice)
        assert sleeps == [5.0]

    async def test_reasoning_effort_only_for_reasoning_models(self) -> None:
        bodies: list[dict[str, object]] = []

        def handler(request: httpx.Request) -> httpx.Response:
            bodies.append(json.loads(request.content))
            return chat_response('{"vendor": "A", "amount": 1}')

        client = httpx.AsyncClient(transport=httpx.MockTransport(handler))
        gpt_oss = OpenAICompatibleProvider(
            name="groq",
            api_key=API_KEY,
            model="openai/gpt-oss-120b",
            base_url="https://api.groq.com/openai/v1",
            client=client,
            reasoning_effort="low",
        )
        llama = OpenAICompatibleProvider(
            name="groq",
            api_key=API_KEY,
            model="llama-3.3-70b-versatile",
            base_url="https://api.groq.com/openai/v1",
            client=client,
            reasoning_effort="low",
        )
        for provider in (gpt_oss, llama):
            await provider.complete(
                [ChatMessage("system", "s"), ChatMessage("user", "u")],
                temperature=0,
                max_tokens=10,
                timeout=5,
            )
        assert bodies[0]["reasoning_effort"] == "low"
        assert "reasoning_effort" not in bodies[1]

    def test_retry_after_parsing(self) -> None:
        from app.modules.ai.providers.base import retry_after_seconds

        assert retry_after_seconds({"retry-after": "7"}, "") == 7.0
        assert retry_after_seconds({}, "Please try again in 1.057499999s.") == pytest.approx(1.0575)
        assert retry_after_seconds({}, "try again in 250ms") == pytest.approx(0.25)
        assert retry_after_seconds({}, "try again in 2m") == 120.0
        assert retry_after_seconds({}, "nothing useful") is None

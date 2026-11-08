from __future__ import annotations

from collections.abc import Sequence

from app.core.config import get_settings
from app.modules.ai.exceptions import AIProviderError
from app.modules.ai.providers.base import AIProvider, ChatMessage, RawCompletion
from app.modules.ai.router import get_ai_provider
from app.modules.ai.schemas import TokenUsage
from tests.conftest import API
from tests.helpers import auth, invite_and_join, register_and_create_org


class FakeProvider(AIProvider):
    name = "fake"
    model = "fake-1"
    base_url = None

    def __init__(self, reply: str | Exception) -> None:
        self.reply = reply
        self.calls = 0

    async def complete(
        self,
        messages: Sequence[ChatMessage],
        *,
        temperature: float,
        max_tokens: int,
        timeout: float,
        json_mode: bool = True,
    ) -> RawCompletion:
        self.calls += 1
        if isinstance(self.reply, Exception):
            raise self.reply
        return RawCompletion(
            text=self.reply, usage=TokenUsage(input_tokens=10, output_tokens=5), model=self.model
        )


async def test_status_reports_configured_provider_without_secrets(client_factory) -> None:  # type: ignore[no-untyped-def]
    org = await register_and_create_org(client_factory())
    response = await org.owner.client.get(f"{API}/ai/status", headers=auth(org.owner.token))
    assert response.status_code == 200, response.text
    body = response.json()
    settings = get_settings()
    assert body["provider"] == settings.ai_provider
    assert set(body) == {
        "provider",
        "model",
        "base_url",
        "configured",
        "timeout_seconds",
        "max_retries",
    }
    assert "key" not in response.text.lower()


async def test_status_requires_integrations_permission(client_factory) -> None:  # type: ignore[no-untyped-def]
    org = await register_and_create_org(client_factory())
    manager = await invite_and_join(org, "MANAGER", client_factory())
    response = await manager.client.get(f"{API}/ai/status", headers=auth(manager.token))
    assert response.status_code == 403
    assert response.json()["error"]["code"] == "insufficient_permissions"


async def test_ping_runs_a_structured_completion_and_records_audit(app, client_factory) -> None:  # type: ignore[no-untyped-def]
    fake = FakeProvider('{"message": "pong", "number": 42}')
    app.dependency_overrides[get_ai_provider] = lambda: fake

    org = await register_and_create_org(client_factory())
    response = await org.owner.client.post(f"{API}/ai/ping", headers=auth(org.owner.token))
    assert response.status_code == 200, response.text
    body = response.json()
    assert body["ok"] is True
    assert body["provider"] == "fake" and body["model"] == "fake-1"
    assert body["reply"] == {"message": "pong", "number": 42}
    assert body["usage"] == {"input_tokens": 10, "output_tokens": 5}
    assert fake.calls == 1

    logs = await org.owner.client.get(
        f"{API}/audit-logs",
        params={"event_type": "ai.ping_executed"},
        headers=auth(org.owner.token),
    )
    assert logs.json()["total"] == 1
    entry = logs.json()["items"][0]
    assert entry["details"]["provider"] == "fake" and entry["details"]["ok"] is True
    assert entry["entity_type"] == "ai_provider"


async def test_ping_surfaces_provider_failures_in_the_error_envelope(app, client_factory) -> None:  # type: ignore[no-untyped-def]
    fake = FakeProvider(
        AIProviderError("groq returned HTTP 401: invalid api key", upstream_status=401)
    )
    app.dependency_overrides[get_ai_provider] = lambda: fake

    org = await register_and_create_org(client_factory())
    response = await org.owner.client.post(f"{API}/ai/ping", headers=auth(org.owner.token))
    assert response.status_code == 502
    assert response.json()["error"]["code"] == "ai_provider_error"


async def test_ping_rejects_unstructured_replies(app, client_factory) -> None:  # type: ignore[no-untyped-def]
    fake = FakeProvider("pong!")  # never valid JSON, even after the repair round-trip
    app.dependency_overrides[get_ai_provider] = lambda: fake

    org = await register_and_create_org(client_factory())
    response = await org.owner.client.post(f"{API}/ai/ping", headers=auth(org.owner.token))
    assert response.status_code == 502
    assert response.json()["error"]["code"] == "ai_response_invalid"
    assert fake.calls == 2

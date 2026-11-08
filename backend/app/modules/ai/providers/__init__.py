"""Provider factory. ``AI_PROVIDER`` selects the backend; API keys never leave this process."""

from __future__ import annotations

from dataclasses import dataclass

from app.core.config import Settings, get_settings
from app.modules.ai.exceptions import AINotConfiguredError
from app.modules.ai.providers.anthropic import AnthropicProvider
from app.modules.ai.providers.base import AIProvider, ChatMessage, RawCompletion
from app.modules.ai.providers.openai_compatible import OpenAICompatibleProvider
from app.modules.ai.schemas import ProviderStatus

__all__ = [
    "AIProvider",
    "AnthropicProvider",
    "ChatMessage",
    "OpenAICompatibleProvider",
    "RawCompletion",
    "build_provider",
    "close_providers",
    "get_provider",
    "provider_status",
    "set_provider_override",
]


@dataclass(frozen=True)
class _ProviderConfig:
    name: str
    api_key: str | None
    model: str
    base_url: str
    env_var: str


def _config_for(settings: Settings) -> _ProviderConfig:
    match settings.ai_provider:
        case "groq":
            return _ProviderConfig(
                "groq",
                settings.groq_api_key,
                settings.groq_model,
                settings.groq_base_url,
                "GROQ_API_KEY",
            )
        case "openai":
            return _ProviderConfig(
                "openai",
                settings.openai_api_key,
                settings.openai_model,
                settings.openai_base_url,
                "OPENAI_API_KEY",
            )
        case "xai":
            return _ProviderConfig(
                "xai",
                settings.xai_api_key,
                settings.xai_model,
                settings.xai_base_url,
                "XAI_API_KEY",
            )
        case "anthropic":
            return _ProviderConfig(
                "anthropic",
                settings.anthropic_api_key,
                settings.anthropic_model,
                settings.anthropic_base_url,
                "ANTHROPIC_API_KEY",
            )
    raise AINotConfiguredError(f"Unknown AI provider '{settings.ai_provider}'")  # pragma: no cover


def provider_status(settings: Settings | None = None) -> ProviderStatus:
    """Describe the configured provider without instantiating it or exposing the key."""
    settings = settings or get_settings()
    cfg = _config_for(settings)
    return ProviderStatus(
        provider=cfg.name,
        model=cfg.model,
        base_url=cfg.base_url,
        configured=bool(cfg.api_key),
        timeout_seconds=settings.ai_timeout_seconds,
        max_retries=settings.ai_max_retries,
    )


def build_provider(settings: Settings | None = None) -> AIProvider:
    settings = settings or get_settings()
    cfg = _config_for(settings)
    if not cfg.api_key:
        raise AINotConfiguredError(
            f"AI provider '{cfg.name}' is selected but {cfg.env_var} is not set",
            details={"provider": cfg.name, "env_var": cfg.env_var},
        )
    if cfg.name == "anthropic":
        return AnthropicProvider(api_key=cfg.api_key, model=cfg.model, base_url=cfg.base_url)
    return OpenAICompatibleProvider(
        name=cfg.name,
        api_key=cfg.api_key,
        model=cfg.model,
        base_url=cfg.base_url,
        reasoning_effort=settings.ai_reasoning_effort,
    )


_cache: dict[tuple[str, str, str], AIProvider] = {}
_override: AIProvider | None = None


def set_provider_override(provider: AIProvider | None) -> None:
    """Install a replacement provider for the whole process (used by the test-suite and the seed)."""
    global _override  # noqa: PLW0603
    _override = provider


def get_provider(settings: Settings | None = None) -> AIProvider:
    """Process-wide provider instance (shares one HTTP client per provider/model/endpoint)."""
    if _override is not None:
        return _override
    settings = settings or get_settings()
    cfg = _config_for(settings)
    key = (cfg.name, cfg.model, cfg.base_url)
    provider = _cache.get(key)
    if provider is None:
        provider = build_provider(settings)
        _cache[key] = provider
    return provider


async def close_providers() -> None:
    for provider in list(_cache.values()):
        await provider.aclose()
    _cache.clear()

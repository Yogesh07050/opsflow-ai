from __future__ import annotations

from typing import Annotated, Any

from fastapi import APIRouter, Depends

from app.api.deps import DbSession, OrgContext, RequestMetaDep, SettingsDep, require_permissions
from app.core.permissions import Permission
from app.core.schemas import ErrorResponse
from app.modules.ai.providers import AIProvider, get_provider, provider_status
from app.modules.ai.schemas import PingReply, PingResponse, ProviderStatus
from app.modules.ai.services.completion import StructuredCompletionService
from app.modules.audit.events import AuditEntity, AuditEvent
from app.modules.audit.service import AuditService

router = APIRouter(prefix="/ai", tags=["ai"])

_ERRORS: dict[int | str, dict[str, Any]] = {
    401: {"model": ErrorResponse},
    403: {"model": ErrorResponse},
    502: {"model": ErrorResponse},
    503: {"model": ErrorResponse},
    504: {"model": ErrorResponse},
}

ManageIntegrations = Annotated[
    OrgContext, Depends(require_permissions(Permission.INTEGRATIONS_MANAGE))
]


def get_ai_provider(settings: SettingsDep) -> AIProvider:
    """Dependency so tests can swap the provider for a fake."""
    return get_provider(settings)


AIProviderDep = Annotated[AIProvider, Depends(get_ai_provider)]


@router.get(
    "/status",
    response_model=ProviderStatus,
    responses=_ERRORS,
    summary="Which AI provider and model are configured (never exposes keys)",
)
async def ai_status(_: ManageIntegrations, settings: SettingsDep) -> ProviderStatus:
    return provider_status(settings)


@router.post(
    "/ping",
    response_model=PingResponse,
    responses=_ERRORS,
    summary="Run a tiny structured completion against the configured provider",
)
async def ai_ping(
    ctx: ManageIntegrations,
    settings: SettingsDep,
    provider: AIProviderDep,
    db: DbSession,
    meta: RequestMetaDep,
) -> PingResponse:
    service = StructuredCompletionService(provider, settings)
    result = await service.complete(
        task="This is a connectivity check.",
        user_input='Reply with exactly this JSON object: {"message": "pong", "number": 42}',
        schema=PingReply,
        temperature=0.0,
        max_tokens=128,
    )
    ok = result.data.message.strip().lower() == "pong" and result.data.number == 42
    await AuditService(db).record(
        event_type=AuditEvent.AI_PING_EXECUTED,
        entity_type=AuditEntity.AI_PROVIDER,
        organization_id=ctx.organization_id,
        actor_user_id=ctx.user.id,
        details={
            "provider": result.provider,
            "model": result.model,
            "ok": ok,
            "attempts": result.attempts,
            "latency_ms": result.latency_ms,
            "input_tokens": result.usage.input_tokens,
            "output_tokens": result.usage.output_tokens,
        },
        ip_address=meta.ip_address,
    )
    await db.commit()
    return PingResponse(
        ok=ok,
        provider=result.provider,
        model=result.model,
        latency_ms=result.latency_ms,
        attempts=result.attempts,
        usage=result.usage,
        reply=result.data,
    )

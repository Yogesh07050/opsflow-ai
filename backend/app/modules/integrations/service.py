"""Integrations: SMTP relay and webhooks (CRUD, encrypted secrets, live tests, deliveries, inbound)."""

from __future__ import annotations

import builtins
import uuid
from typing import TYPE_CHECKING, Any

from pydantic import ValidationError
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import OrgContext
from app.core.config import Settings, get_settings
from app.core.exceptions import (
    AuthenticationError,
    ConflictError,
    NotFoundError,
    ValidationFailedError,
)
from app.core.pagination import PageParams, paginate_statement
from app.core.time import utcnow
from app.modules.audit.events import AuditEntity, AuditEvent
from app.modules.audit.service import AuditService
from app.modules.integrations.crypto import decrypt_secret, encrypt_secret
from app.modules.integrations.models import (
    DeliveryStatus,
    Integration,
    IntegrationKind,
    WebhookDelivery,
)
from app.modules.integrations.schemas import (
    CONFIG_SCHEMAS,
    InboundWebhookPayload,
    IntegrationCreate,
    IntegrationTestResult,
    IntegrationUpdate,
)
from app.modules.integrations.webhooks import attempt_delivery, verify_signature
from app.modules.operations.models import OperationRequest

if TYPE_CHECKING:
    from app.modules.notifications.email import SMTPSettings


def _validated_config(kind: IntegrationKind, config: dict[str, Any]) -> dict[str, Any]:
    try:
        return CONFIG_SCHEMAS[kind].model_validate(config).model_dump(mode="json")
    except ValidationError as exc:
        raise ValidationFailedError(
            "Invalid integration configuration",
            code="invalid_integration_config",
            details=[{"loc": [str(p) for p in e["loc"]], "msg": e["msg"]} for e in exc.errors()],
        ) from exc


class IntegrationService:
    def __init__(self, session: AsyncSession, *, settings: Settings | None = None) -> None:
        self.session = session
        self.settings = settings or get_settings()
        self.audit = AuditService(session)

    # ── CRUD ─────────────────────────────────────────────────────────────────
    async def list(
        self, ctx: OrgContext, params: PageParams, *, kind: IntegrationKind | None = None
    ) -> tuple[list[Integration], int]:
        stmt = (
            select(Integration)
            .where(Integration.organization_id == ctx.organization_id)
            .order_by(Integration.created_at.asc())
        )
        if kind:
            stmt = stmt.where(Integration.kind == kind)
        return await paginate_statement(self.session, stmt, params)

    async def get(self, ctx: OrgContext, integration_id: uuid.UUID) -> Integration:
        integration = (
            await self.session.execute(
                select(Integration).where(
                    Integration.id == integration_id,
                    Integration.organization_id == ctx.organization_id,
                )
            )
        ).scalar_one_or_none()
        if integration is None:
            raise NotFoundError("Integration not found", code="integration_not_found")
        return integration

    async def create(self, ctx: OrgContext, payload: IntegrationCreate) -> Integration:
        config = _validated_config(payload.kind, payload.config)
        if payload.kind == IntegrationKind.WEBHOOK and not payload.secret:
            raise ValidationFailedError("Webhooks require a signing secret", code="secret_required")
        integration = Integration(
            organization_id=ctx.organization_id,
            kind=payload.kind,
            name=payload.name.strip(),
            is_enabled=payload.is_enabled,
            config=config,
            secret_encrypted=encrypt_secret(payload.secret) if payload.secret else None,
            created_by_user_id=ctx.user.id,
        )
        self.session.add(integration)
        try:
            await self.session.flush()
        except IntegrityError as exc:
            await self.session.rollback()
            raise ConflictError(
                "An integration with this name already exists", code="integration_name_taken"
            ) from exc
        await self.audit.record(
            event_type=AuditEvent.INTEGRATION_CREATED,
            entity_type=AuditEntity.INTEGRATION,
            entity_id=integration.id,
            organization_id=ctx.organization_id,
            actor_user_id=ctx.user.id,
            details={
                "kind": payload.kind.value,
                "name": integration.name,
                "config": _safe_config(config),
            },
        )
        await self.session.commit()
        return integration

    async def update(
        self, ctx: OrgContext, integration_id: uuid.UUID, payload: IntegrationUpdate
    ) -> Integration:
        integration = await self.get(ctx, integration_id)
        changes: dict[str, Any] = {}
        if payload.name is not None and payload.name.strip() != integration.name:
            integration.name = payload.name.strip()
            changes["name"] = integration.name
        if payload.config is not None:
            integration.config = _validated_config(integration.kind, payload.config)
            changes["config"] = _safe_config(integration.config)
        if payload.secret is not None:
            integration.secret_encrypted = encrypt_secret(payload.secret)
            changes["secret"] = "rotated"
        if payload.is_enabled is not None and payload.is_enabled != integration.is_enabled:
            integration.is_enabled = payload.is_enabled
            changes["is_enabled"] = payload.is_enabled
        if changes:
            await self.audit.record(
                event_type=AuditEvent.INTEGRATION_UPDATED,
                entity_type=AuditEntity.INTEGRATION,
                entity_id=integration.id,
                organization_id=ctx.organization_id,
                actor_user_id=ctx.user.id,
                details=changes,
            )
        try:
            await self.session.commit()
        except IntegrityError as exc:
            await self.session.rollback()
            raise ConflictError(
                "An integration with this name already exists", code="integration_name_taken"
            ) from exc
        return integration

    async def delete(self, ctx: OrgContext, integration_id: uuid.UUID) -> None:
        integration = await self.get(ctx, integration_id)
        await self.audit.record(
            event_type=AuditEvent.INTEGRATION_DELETED,
            entity_type=AuditEntity.INTEGRATION,
            entity_id=integration.id,
            organization_id=ctx.organization_id,
            actor_user_id=ctx.user.id,
            details={"kind": integration.kind.value, "name": integration.name},
        )
        await self.session.delete(integration)
        await self.session.commit()

    # ── Lookups used by other modules ────────────────────────────────────────
    async def active_smtp(self, organization_id: uuid.UUID) -> SMTPSettings | None:
        from app.modules.notifications.email import SMTPSettings

        integration = (
            await self.session.execute(
                select(Integration)
                .where(
                    Integration.organization_id == organization_id,
                    Integration.kind == IntegrationKind.SMTP,
                    Integration.is_enabled.is_(True),
                )
                .order_by(Integration.created_at.asc())
                .limit(1)
            )
        ).scalar_one_or_none()
        if integration is None:
            return None
        cfg = integration.config
        return SMTPSettings(
            host=cfg["host"],
            port=int(cfg.get("port", 587)),
            username=cfg.get("username"),
            password=decrypt_secret(integration.secret_encrypted)
            if integration.secret_encrypted
            else None,
            from_email=cfg["from_email"],
            from_name=cfg.get("from_name"),
            use_tls=bool(cfg.get("use_tls", True)),
            use_ssl=bool(cfg.get("use_ssl", False)),
            source="integration",
        )

    # ── Live tests ───────────────────────────────────────────────────────────
    async def test(self, ctx: OrgContext, integration_id: uuid.UUID) -> IntegrationTestResult:
        integration = await self.get(ctx, integration_id)
        if integration.kind == IntegrationKind.SMTP:
            result = await self._test_smtp(ctx, integration)
        else:
            result = await self._test_webhook(ctx, integration)
        integration.last_tested_at = utcnow()
        integration.last_test_ok = result.ok
        integration.last_test_message = result.message[:1000]
        await self.audit.record(
            event_type=AuditEvent.INTEGRATION_TESTED,
            entity_type=AuditEntity.INTEGRATION,
            entity_id=integration.id,
            organization_id=ctx.organization_id,
            actor_user_id=ctx.user.id,
            details={
                "kind": integration.kind.value,
                "ok": result.ok,
                "message": result.message[:300],
            },
        )
        await self.session.commit()
        return result

    async def _test_smtp(self, ctx: OrgContext, integration: Integration) -> IntegrationTestResult:
        from app.modules.notifications.email import SMTPSettings, send_email

        cfg = integration.config
        smtp = SMTPSettings(
            host=cfg["host"],
            port=int(cfg.get("port", 587)),
            username=cfg.get("username"),
            password=decrypt_secret(integration.secret_encrypted)
            if integration.secret_encrypted
            else None,
            from_email=cfg["from_email"],
            from_name=cfg.get("from_name"),
            use_tls=bool(cfg.get("use_tls", True)),
            use_ssl=bool(cfg.get("use_ssl", False)),
            source="integration",
        )
        try:
            await send_email(
                smtp,
                to_email=ctx.user.email,
                to_name=ctx.user.full_name,
                subject=f"[{ctx.organization.name}] OpsFlow SMTP test",
                text=f"This is a test message from OpsFlow AI confirming that the integration '{integration.name}' works.",  # noqa: E501
            )
        except Exception as exc:
            return IntegrationTestResult(ok=False, message=f"{exc.__class__.__name__}: {exc}"[:500])
        return IntegrationTestResult(ok=True, message=f"Test e-mail sent to {ctx.user.email}")

    async def _test_webhook(
        self, ctx: OrgContext, integration: Integration
    ) -> IntegrationTestResult:
        delivery = WebhookDelivery(
            organization_id=ctx.organization_id,
            integration_id=integration.id,
            event_type="integration.test",
            event_id=f"integration.test:{uuid.uuid4().hex}",
            payload={
                "message": "OpsFlow webhook test",
                "triggered_by": ctx.user.email,
                "organization": ctx.organization.slug,
            },
            status=DeliveryStatus.PENDING,
            max_attempts=1,
            next_attempt_at=utcnow(),
        )
        self.session.add(delivery)
        await self.session.flush()
        result = await attempt_delivery(self.session, delivery.id)
        assert result is not None
        ok = result.status == DeliveryStatus.DELIVERED
        return IntegrationTestResult(
            ok=ok,
            message=f"HTTP {result.response_status}"
            if result.response_status
            else (result.error or "no response"),
            details={"delivery_id": str(result.id), "response_status": result.response_status},
        )

    # ── Deliveries ───────────────────────────────────────────────────────────
    async def deliveries(
        self,
        ctx: OrgContext,
        params: PageParams,
        *,
        integration_id: uuid.UUID | None = None,
        status: DeliveryStatus | None = None,
    ) -> tuple[builtins.list[WebhookDelivery], int]:
        stmt = (
            select(WebhookDelivery)
            .where(WebhookDelivery.organization_id == ctx.organization_id)
            .order_by(WebhookDelivery.created_at.desc())
        )
        if integration_id:
            stmt = stmt.where(WebhookDelivery.integration_id == integration_id)
        if status:
            stmt = stmt.where(WebhookDelivery.status == status)
        return await paginate_statement(self.session, stmt, params)

    async def redeliver(self, ctx: OrgContext, delivery_id: uuid.UUID) -> WebhookDelivery:
        delivery = (
            await self.session.execute(
                select(WebhookDelivery).where(
                    WebhookDelivery.id == delivery_id,
                    WebhookDelivery.organization_id == ctx.organization_id,
                )
            )
        ).scalar_one_or_none()
        if delivery is None:
            raise NotFoundError("Delivery not found", code="delivery_not_found")
        delivery.status = DeliveryStatus.PENDING
        delivery.max_attempts = max(delivery.max_attempts, delivery.attempts + 1)
        delivery.next_attempt_at = utcnow()
        await self.session.commit()
        result = await attempt_delivery(self.session, delivery.id)
        assert result is not None
        return result

    # ── Inbound ──────────────────────────────────────────────────────────────
    async def handle_inbound(
        self,
        integration_id: uuid.UUID,
        *,
        raw_body: bytes,
        signature: str | None,
        payload: InboundWebhookPayload,
    ) -> OperationRequest | None:
        integration = await self.session.get(Integration, integration_id)
        if (
            integration is None
            or integration.kind != IntegrationKind.WEBHOOK
            or not integration.is_enabled
            or not integration.config.get("accept_inbound")
            or not integration.secret_encrypted
        ):
            raise NotFoundError("Inbound endpoint not found", code="inbound_not_found")
        secret = decrypt_secret(integration.secret_encrypted)
        if not verify_signature(secret, signature, raw_body):
            raise AuthenticationError("Invalid webhook signature", code="invalid_signature")
        request = (
            await self.session.execute(
                select(OperationRequest).where(
                    OperationRequest.organization_id == integration.organization_id,
                    OperationRequest.reference == payload.request_reference.upper(),
                )
            )
        ).scalar_one_or_none()
        await self.audit.record(
            event_type=AuditEvent.WEBHOOK_RECEIVED,
            entity_type=AuditEntity.REQUEST if request else AuditEntity.INTEGRATION,
            entity_id=request.id if request else integration.id,
            organization_id=integration.organization_id,
            details={
                "integration": integration.name,
                "event": payload.event,
                "request_reference": payload.request_reference,
                "message": payload.message[:500],
                "external_reference": payload.external_reference,
                "matched": request is not None,
            },
        )
        await self.session.commit()
        return request


def _safe_config(config: dict[str, Any]) -> dict[str, Any]:
    return {k: v for k, v in config.items() if k not in ("password", "secret")}

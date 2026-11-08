from __future__ import annotations

import uuid
from datetime import datetime
from typing import Any, Literal

from pydantic import AnyHttpUrl, BaseModel, EmailStr, Field, field_validator, model_validator

from app.core.schemas import ORMModel
from app.modules.integrations.models import DeliveryStatus, IntegrationKind

WEBHOOK_EVENTS: tuple[str, ...] = (
    "request.submitted",
    "request.needs_information",
    "request.approved",
    "request.rejected",
    "request.completed",
    "request.failed",
    "request.cancelled",
    "approval.requested",
    "approval.decided",
    "document.processed",
    "integration.test",
)


class SMTPConfig(BaseModel):
    host: str = Field(min_length=1, max_length=255)
    port: int = Field(default=587, ge=1, le=65535)
    username: str | None = Field(default=None, max_length=255)
    from_email: EmailStr
    from_name: str | None = Field(default=None, max_length=120)
    use_tls: bool = True  # STARTTLS
    use_ssl: bool = False  # implicit TLS (465)

    @model_validator(mode="after")
    def _tls_modes(self) -> SMTPConfig:
        if self.use_tls and self.use_ssl:
            raise ValueError("Choose either STARTTLS (use_tls) or implicit SSL (use_ssl), not both")
        return self


class WebhookConfig(BaseModel):
    url: AnyHttpUrl
    events: list[str] = Field(default_factory=lambda: list(WEBHOOK_EVENTS), min_length=1)
    description: str | None = Field(default=None, max_length=500)
    # Inbound: accept signed calls from this partner at /integrations/{id}/inbound.
    accept_inbound: bool = False

    @field_validator("events")
    @classmethod
    def _known_events(cls, value: list[str]) -> list[str]:
        unknown = sorted(set(value) - set(WEBHOOK_EVENTS))
        if unknown:
            raise ValueError(f"Unknown events: {', '.join(unknown)}")
        return sorted(set(value))

    @field_validator("url")
    @classmethod
    def _https_in_production(cls, value: AnyHttpUrl) -> AnyHttpUrl:
        from app.core.config import get_settings

        if get_settings().is_production and value.scheme != "https":
            raise ValueError("Webhook URLs must use https in production")
        return value


CONFIG_SCHEMAS: dict[IntegrationKind, type[BaseModel]] = {
    IntegrationKind.SMTP: SMTPConfig,
    IntegrationKind.WEBHOOK: WebhookConfig,
}


class IntegrationCreate(BaseModel):
    kind: IntegrationKind
    name: str = Field(min_length=2, max_length=120)
    config: dict[str, Any]
    secret: str | None = Field(
        default=None,
        min_length=1,
        max_length=512,
        description="SMTP password or webhook signing secret",
    )
    is_enabled: bool = True


class IntegrationUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=2, max_length=120)
    config: dict[str, Any] | None = None
    secret: str | None = Field(default=None, min_length=1, max_length=512)
    is_enabled: bool | None = None


class IntegrationRead(ORMModel):
    id: uuid.UUID
    kind: IntegrationKind
    name: str
    is_enabled: bool
    config: dict[str, Any]
    has_secret: bool = False
    last_tested_at: datetime | None
    last_test_ok: bool | None
    last_test_message: str | None
    created_at: datetime
    updated_at: datetime


class IntegrationTestResult(BaseModel):
    ok: bool
    message: str
    details: dict[str, Any] | None = None


class WebhookDeliveryRead(ORMModel):
    id: uuid.UUID
    integration_id: uuid.UUID
    event_type: str
    event_id: str
    status: DeliveryStatus
    attempts: int
    max_attempts: int
    last_attempt_at: datetime | None
    next_attempt_at: datetime | None
    response_status: int | None
    error: str | None
    delivered_at: datetime | None
    created_at: datetime


class InboundWebhookPayload(BaseModel):
    event: Literal["note", "status"] = "note"
    request_reference: str = Field(min_length=3, max_length=20)
    message: str = Field(min_length=1, max_length=2000)
    external_reference: str | None = Field(default=None, max_length=120)


class InboundWebhookResponse(BaseModel):
    accepted: bool
    request_id: uuid.UUID | None

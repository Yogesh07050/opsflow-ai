from __future__ import annotations

import uuid
from typing import Annotated, Any

from fastapi import APIRouter, Depends, Header, Query, Request, Response, status

from app.api.deps import DbSession, OrgContext, SettingsDep, require_permissions
from app.core.pagination import Page, PageParamsDep
from app.core.permissions import Permission
from app.core.schemas import ErrorResponse
from app.modules.integrations.models import DeliveryStatus, Integration, IntegrationKind
from app.modules.integrations.schemas import (
    WEBHOOK_EVENTS,
    InboundWebhookPayload,
    InboundWebhookResponse,
    IntegrationCreate,
    IntegrationRead,
    IntegrationTestResult,
    IntegrationUpdate,
    WebhookDeliveryRead,
)
from app.modules.integrations.service import IntegrationService
from app.modules.integrations.webhooks import SIGNATURE_HEADER

router = APIRouter(prefix="/integrations", tags=["integrations"])
_ERRORS: dict[int | str, dict[str, Any]] = {
    401: {"model": ErrorResponse},
    403: {"model": ErrorResponse},
    404: {"model": ErrorResponse},
    409: {"model": ErrorResponse},
    422: {"model": ErrorResponse},
}
Manage = Annotated[OrgContext, Depends(require_permissions(Permission.INTEGRATIONS_MANAGE))]


def _read(integration: Integration) -> IntegrationRead:
    model = IntegrationRead.model_validate(integration)
    model.has_secret = bool(integration.secret_encrypted)
    return model


@router.get("/events", summary="Webhook event catalogue")
async def list_events(_: Manage) -> list[str]:
    return list(WEBHOOK_EVENTS)


@router.get(
    "", response_model=Page[IntegrationRead], responses=_ERRORS, summary="Configured integrations"
)
async def list_integrations(
    ctx: Manage, db: DbSession, params: PageParamsDep, kind: IntegrationKind | None = None
) -> Page[IntegrationRead]:
    items, total = await IntegrationService(db).list(ctx, params, kind=kind)
    return Page.build([_read(i) for i in items], total, params)


@router.post(
    "",
    response_model=IntegrationRead,
    status_code=status.HTTP_201_CREATED,
    responses=_ERRORS,
    summary="Create an integration",
)
async def create_integration(
    payload: IntegrationCreate, ctx: Manage, db: DbSession, settings: SettingsDep
) -> IntegrationRead:
    return _read(await IntegrationService(db, settings=settings).create(ctx, payload))


@router.get(
    "/deliveries",
    response_model=Page[WebhookDeliveryRead],
    responses=_ERRORS,
    summary="Webhook delivery log",
)
async def list_deliveries(
    ctx: Manage,
    db: DbSession,
    params: PageParamsDep,
    integration_id: uuid.UUID | None = None,
    status_filter: Annotated[DeliveryStatus | None, Query(alias="status")] = None,
) -> Page[WebhookDeliveryRead]:
    items, total = await IntegrationService(db).deliveries(
        ctx, params, integration_id=integration_id, status=status_filter
    )
    return Page.build([WebhookDeliveryRead.model_validate(d) for d in items], total, params)


@router.post(
    "/deliveries/{delivery_id}/redeliver",
    response_model=WebhookDeliveryRead,
    responses=_ERRORS,
    summary="Re-send a delivery",
)
async def redeliver(delivery_id: uuid.UUID, ctx: Manage, db: DbSession) -> WebhookDeliveryRead:
    return WebhookDeliveryRead.model_validate(
        await IntegrationService(db).redeliver(ctx, delivery_id)
    )


@router.get(
    "/{integration_id}", response_model=IntegrationRead, responses=_ERRORS, summary="Integration"
)
async def get_integration(integration_id: uuid.UUID, ctx: Manage, db: DbSession) -> IntegrationRead:
    return _read(await IntegrationService(db).get(ctx, integration_id))


@router.patch(
    "/{integration_id}",
    response_model=IntegrationRead,
    responses=_ERRORS,
    summary="Update an integration",
)
async def update_integration(
    integration_id: uuid.UUID, payload: IntegrationUpdate, ctx: Manage, db: DbSession
) -> IntegrationRead:
    return _read(await IntegrationService(db).update(ctx, integration_id, payload))


@router.delete(
    "/{integration_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    responses=_ERRORS,
    summary="Delete an integration",
)
async def delete_integration(integration_id: uuid.UUID, ctx: Manage, db: DbSession) -> Response:
    await IntegrationService(db).delete(ctx, integration_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.post(
    "/{integration_id}/test",
    response_model=IntegrationTestResult,
    responses=_ERRORS,
    summary="Send a test e-mail / webhook",
)
async def test_integration(
    integration_id: uuid.UUID, ctx: Manage, db: DbSession, settings: SettingsDep
) -> IntegrationTestResult:
    return await IntegrationService(db, settings=settings).test(ctx, integration_id)


@router.post(
    "/{integration_id}/inbound",
    response_model=InboundWebhookResponse,
    status_code=status.HTTP_202_ACCEPTED,
    responses={401: {"model": ErrorResponse}, 404: {"model": ErrorResponse}},
    summary="Signed inbound webhook from an external system (no user session)",
)
async def inbound_webhook(
    integration_id: uuid.UUID,
    request: Request,
    db: DbSession,
    signature: Annotated[str | None, Header(alias=SIGNATURE_HEADER)] = None,
) -> InboundWebhookResponse:
    raw = await request.body()
    payload = InboundWebhookPayload.model_validate_json(raw)
    matched = await IntegrationService(db).handle_inbound(
        integration_id, raw_body=raw, signature=signature, payload=payload
    )
    return InboundWebhookResponse(accepted=True, request_id=matched.id if matched else None)

from __future__ import annotations

import uuid
from typing import Any

from fastapi import APIRouter

from app.api.deps import CurrentOrg, DbSession
from app.core.pagination import Page, PageParamsDep
from app.core.schemas import ErrorResponse
from app.modules.notifications.schemas import NotificationRead, UnreadCount
from app.modules.notifications.service import NotificationService

router = APIRouter(prefix="/notifications", tags=["notifications"])
_ERRORS: dict[int | str, dict[str, Any]] = {
    401: {"model": ErrorResponse},
    403: {"model": ErrorResponse},
    404: {"model": ErrorResponse},
}


@router.get(
    "", response_model=Page[NotificationRead], responses=_ERRORS, summary="My notifications"
)
async def list_notifications(
    ctx: CurrentOrg, db: DbSession, params: PageParamsDep, unread_only: bool = False
) -> Page[NotificationRead]:
    items, total = await NotificationService(db).list(ctx, params, unread_only=unread_only)
    return Page.build([NotificationRead.model_validate(n) for n in items], total, params)


@router.get("/unread-count", response_model=UnreadCount, responses=_ERRORS, summary="Unread badge")
async def unread_count(ctx: CurrentOrg, db: DbSession) -> UnreadCount:
    return UnreadCount(unread=await NotificationService(db).unread_count(ctx))


@router.post(
    "/read-all", response_model=UnreadCount, responses=_ERRORS, summary="Mark everything as read"
)
async def read_all(ctx: CurrentOrg, db: DbSession) -> UnreadCount:
    await NotificationService(db).mark_all_read(ctx)
    return UnreadCount(unread=0)


@router.post(
    "/{notification_id}/read",
    response_model=NotificationRead,
    responses=_ERRORS,
    summary="Mark one as read",
)
async def read_one(notification_id: uuid.UUID, ctx: CurrentOrg, db: DbSession) -> NotificationRead:
    return NotificationRead.model_validate(
        await NotificationService(db).mark_read(ctx, notification_id)
    )

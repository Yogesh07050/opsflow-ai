from __future__ import annotations

import uuid
from datetime import datetime
from typing import Any

from pydantic import BaseModel

from app.core.schemas import ORMModel
from app.modules.notifications.models import EmailStatus, NotificationKind


class NotificationRead(ORMModel):
    id: uuid.UUID
    kind: NotificationKind
    title: str
    body: str
    request_id: uuid.UUID | None
    approval_request_id: uuid.UUID | None
    payload: dict[str, Any] | None
    read_at: datetime | None
    email_status: EmailStatus
    created_at: datetime


class UnreadCount(BaseModel):
    unread: int

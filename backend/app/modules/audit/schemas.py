from __future__ import annotations

import uuid
from datetime import datetime
from typing import Any

from app.core.schemas import ORMModel, UserBrief


class AuditLogRead(ORMModel):
    id: uuid.UUID
    organization_id: uuid.UUID | None
    actor: UserBrief | None
    event_type: str
    entity_type: str
    entity_id: uuid.UUID | None
    details: dict[str, Any]
    created_at: datetime

"""Recording and querying audit events."""

from __future__ import annotations

import re
import uuid
from typing import Any

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.core.pagination import PageParams, paginate_statement
from app.modules.audit.events import AuditEntity, AuditEvent
from app.modules.audit.models import AuditLog

# Keys that must never be persisted in audit metadata, whatever the caller passes.
_SENSITIVE_KEY = re.compile(
    r"(password|passwd|secret|token|api[_-]?key|authorization|cookie)", re.IGNORECASE
)
_MAX_STRING = 2000


def scrub_details(details: dict[str, Any] | None) -> dict[str, Any]:
    """Drop sensitive keys and truncate long strings (recursively)."""
    if not details:
        return {}

    def _scrub(value: Any) -> Any:
        if isinstance(value, dict):
            return {k: _scrub(v) for k, v in value.items() if not _SENSITIVE_KEY.search(str(k))}
        if isinstance(value, list | tuple):
            return [_scrub(v) for v in value]
        if isinstance(value, str) and len(value) > _MAX_STRING:
            return value[:_MAX_STRING] + "…"
        if isinstance(value, uuid.UUID):
            return str(value)
        return value

    result = _scrub(details)
    return result if isinstance(result, dict) else {}


class AuditService:
    def __init__(self, session: AsyncSession) -> None:
        self.session = session

    async def record(
        self,
        *,
        event_type: AuditEvent | str,
        entity_type: AuditEntity | str,
        entity_id: uuid.UUID | None = None,
        organization_id: uuid.UUID | None = None,
        actor_user_id: uuid.UUID | None = None,
        details: dict[str, Any] | None = None,
        ip_address: str | None = None,
    ) -> AuditLog:
        """Add an event to the current transaction (caller commits)."""
        entry = AuditLog(
            organization_id=organization_id,
            actor_user_id=actor_user_id,
            event_type=str(event_type),
            entity_type=str(entity_type),
            entity_id=entity_id,
            details=scrub_details(details),
            ip_address=ip_address,
        )
        self.session.add(entry)
        await self.session.flush()
        return entry

    async def list_for_organization(
        self,
        organization_id: uuid.UUID,
        params: PageParams,
        *,
        actor_user_id: uuid.UUID | None = None,
        event_type: str | None = None,
        entity_type: str | None = None,
        entity_id: uuid.UUID | None = None,
    ) -> tuple[list[AuditLog], int]:
        stmt = (
            select(AuditLog)
            .options(selectinload(AuditLog.actor))
            .where(AuditLog.organization_id == organization_id)
            .order_by(AuditLog.created_at.desc(), AuditLog.id.desc())
        )
        if actor_user_id is not None:
            stmt = stmt.where(AuditLog.actor_user_id == actor_user_id)
        if event_type:
            stmt = stmt.where(AuditLog.event_type == event_type)
        if entity_type:
            stmt = stmt.where(AuditLog.entity_type == entity_type)
        if entity_id is not None:
            stmt = stmt.where(AuditLog.entity_id == entity_id)
        return await paginate_statement(self.session, stmt, params)

from __future__ import annotations

import re
import uuid
from datetime import datetime
from typing import Any

from pydantic import BaseModel, EmailStr, Field, field_validator

from app.core.permissions import Role
from app.core.schemas import OrganizationBrief, ORMModel, UserBrief

SLUG_PATTERN = re.compile(r"^[a-z0-9](?:[a-z0-9-]{0,118}[a-z0-9])?$")


class OrganizationCreate(BaseModel):
    name: str = Field(min_length=2, max_length=200)
    slug: str | None = Field(default=None, min_length=2, max_length=120)

    @field_validator("name")
    @classmethod
    def _strip_name(cls, value: str) -> str:
        value = value.strip()
        if len(value) < 2:
            raise ValueError("Organisation name must be at least 2 characters")
        return value

    @field_validator("slug")
    @classmethod
    def _validate_slug(cls, value: str | None) -> str | None:
        if value is None:
            return None
        value = value.strip().lower()
        if not SLUG_PATTERN.match(value):
            raise ValueError("Slug may contain lower-case letters, digits and hyphens only")
        return value


class OrganizationUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=2, max_length=200)
    settings: dict[str, Any] | None = None

    @field_validator("name")
    @classmethod
    def _strip_name(cls, value: str | None) -> str | None:
        if value is None:
            return None
        value = value.strip()
        if len(value) < 2:
            raise ValueError("Organisation name must be at least 2 characters")
        return value

    @field_validator("settings")
    @classmethod
    def _limit_settings(cls, value: dict[str, Any] | None) -> dict[str, Any] | None:
        if value is not None and len(str(value)) > 20_000:
            raise ValueError("Settings payload is too large")
        return value


class OrganizationRead(ORMModel):
    id: uuid.UUID
    name: str
    slug: str
    settings: dict[str, Any]
    is_active: bool
    created_at: datetime
    updated_at: datetime


class OrganizationSummary(BaseModel):
    members_total: int
    members_by_role: dict[Role, int]
    pending_invitations: int
    created_at: datetime


class MemberRead(ORMModel):
    id: uuid.UUID
    user: UserBrief
    role: Role
    status: str
    joined_at: datetime
    invited_by: UserBrief | None


class MemberRoleUpdate(BaseModel):
    role: Role


class InvitationCreate(BaseModel):
    email: EmailStr
    role: Role


class InvitationRead(ORMModel):
    id: uuid.UUID
    email: str
    role: Role
    status: str
    expires_at: datetime
    created_at: datetime
    invited_by: UserBrief | None


class InvitationCreated(InvitationRead):
    """Returned once, at creation time — the raw token is never retrievable again."""

    token: str
    accept_url: str


class InvitationPreview(BaseModel):
    organization: OrganizationBrief
    email: str
    role: Role
    status: str
    expires_at: datetime


class InvitationAccept(BaseModel):
    token: str = Field(min_length=16, max_length=512)


class MyMembershipRead(ORMModel):
    organization: OrganizationBrief
    role: Role
    status: str
    joined_at: datetime

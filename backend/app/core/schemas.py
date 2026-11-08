"""Pydantic building blocks shared across modules."""

from __future__ import annotations

import uuid
from typing import Any

from pydantic import BaseModel, ConfigDict


class ORMModel(BaseModel):
    """Response model that can be built from ORM instances."""

    model_config = ConfigDict(from_attributes=True)


class UserBrief(ORMModel):
    id: uuid.UUID
    email: str
    full_name: str


class OrganizationBrief(ORMModel):
    id: uuid.UUID
    name: str
    slug: str


class ErrorDetail(BaseModel):
    code: str
    message: str
    details: Any | None = None


class ErrorResponse(BaseModel):
    error: ErrorDetail
    request_id: str | None = None


class MessageResponse(BaseModel):
    message: str

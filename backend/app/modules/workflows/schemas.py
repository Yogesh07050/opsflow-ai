from __future__ import annotations

import uuid
from datetime import datetime
from typing import Any

from pydantic import BaseModel, Field

from app.core.schemas import ORMModel
from app.modules.operations.models import RequestStatus, RequestType
from app.modules.workflows.models import ExecutionStatus, StepStatus, StepType


class WorkflowStepDefinitionRead(BaseModel):
    name: str
    type: StepType
    config: dict[str, Any] = Field(default_factory=dict)


class WorkflowDefinitionRead(ORMModel):
    id: uuid.UUID
    key: str
    name: str
    description: str
    request_type: RequestType
    version: int
    is_active: bool
    steps: list[dict[str, Any]]
    created_at: datetime
    updated_at: datetime


class WorkflowDefinitionUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=2, max_length=200)
    description: str | None = Field(default=None, max_length=2000)
    is_active: bool | None = None


class RequestBrief(ORMModel):
    id: uuid.UUID
    reference: str
    title: str
    request_type: RequestType
    status: RequestStatus


class DefinitionBrief(ORMModel):
    id: uuid.UUID
    key: str
    name: str
    version: int


class StepRead(ORMModel):
    id: uuid.UUID
    index: int
    name: str
    step_type: StepType
    status: StepStatus
    input_ref: dict[str, Any] | None
    output_ref: dict[str, Any] | None
    error: str | None
    retry_count: int
    started_at: datetime | None
    completed_at: datetime | None


class ExecutionListItem(ORMModel):
    id: uuid.UUID
    request: RequestBrief
    definition: DefinitionBrief
    status: ExecutionStatus
    current_step_index: int
    outcome: str | None
    error: str | None
    retry_count: int
    started_at: datetime | None
    finished_at: datetime | None
    created_at: datetime
    updated_at: datetime


class ExecutionRead(ExecutionListItem):
    context: dict[str, Any]
    steps: list[StepRead]

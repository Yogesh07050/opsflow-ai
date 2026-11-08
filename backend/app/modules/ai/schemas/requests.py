"""Model outputs about a whole request (classification, summary, gaps, explanations)."""

from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, Field

from app.modules.operations.models import RequestPriority, RequestType


class RequestClassification(BaseModel):
    request_type: RequestType = Field(description="The type the request content actually describes")
    matches_declared_type: bool
    category: str = Field(max_length=100)
    suggested_priority: RequestPriority
    confidence: float = Field(ge=0, le=1)
    reasoning: str = Field(max_length=400)


class RequestSummary(BaseModel):
    summary: str = Field(max_length=600, description="Two or three plain sentences for an approver")
    key_points: list[str] = Field(default_factory=list, max_length=6)
    risks: list[str] = Field(default_factory=list, max_length=4)


class MissingItem(BaseModel):
    field: str = Field(max_length=100)
    reason: str = Field(max_length=300)
    importance: Literal["required", "recommended"]


class MissingInformation(BaseModel):
    complete: bool
    missing: list[MissingItem] = Field(default_factory=list, max_length=10)
    questions_for_submitter: list[str] = Field(default_factory=list, max_length=6)


class ValidationExplanation(BaseModel):
    explanation: str = Field(max_length=800, description="Plain language for the submitter")
    suggested_actions: list[str] = Field(default_factory=list, max_length=6)

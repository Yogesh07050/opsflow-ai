"""Pydantic schemas shared by the AI layer."""

from __future__ import annotations

from pydantic import BaseModel, Field


class TokenUsage(BaseModel):
    input_tokens: int = 0
    output_tokens: int = 0

    @property
    def total_tokens(self) -> int:
        return self.input_tokens + self.output_tokens

    def __add__(self, other: TokenUsage) -> TokenUsage:
        return TokenUsage(
            input_tokens=self.input_tokens + other.input_tokens,
            output_tokens=self.output_tokens + other.output_tokens,
        )


class ProviderStatus(BaseModel):
    provider: str
    model: str
    base_url: str | None
    configured: bool
    timeout_seconds: int
    max_retries: int


class StructuredResult[T](BaseModel):
    """A validated structured completion plus everything needed for traceability."""

    data: T
    raw_text: str
    usage: TokenUsage
    provider: str
    model: str
    latency_ms: int
    attempts: int
    prompt_version: str


class PingReply(BaseModel):
    """What the model is asked to return for a connectivity check."""

    message: str = Field(max_length=50)
    number: int


class PingResponse(BaseModel):
    ok: bool
    provider: str
    model: str
    latency_ms: int
    attempts: int
    usage: TokenUsage
    reply: PingReply

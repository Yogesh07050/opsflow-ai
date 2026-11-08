"""Run a structured completion and persist it as an ``AIExtraction`` row — success or failure."""

from __future__ import annotations

import logging
import uuid
from collections.abc import Awaitable, Callable

from pydantic import BaseModel
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import Settings, get_settings
from app.modules.ai.exceptions import AIError
from app.modules.ai.models import AIExtraction, ExtractionKind, ExtractionStatus
from app.modules.ai.prompts import PROMPT_VERSION
from app.modules.ai.providers import get_provider
from app.modules.ai.providers.base import AIProvider
from app.modules.ai.schemas import StructuredResult
from app.modules.ai.services.completion import StructuredCompletionService

logger = logging.getLogger(__name__)


class AIRecorder:
    """Thin orchestration layer used by the document and request services."""

    def __init__(
        self,
        session: AsyncSession,
        *,
        settings: Settings | None = None,
        provider: AIProvider | None = None,
    ) -> None:
        self.session = session
        self.settings = settings or get_settings()
        self.provider = provider or get_provider(self.settings)
        self.completions = StructuredCompletionService(self.provider, self.settings)

    async def run[T: BaseModel](
        self,
        *,
        kind: ExtractionKind,
        organization_id: uuid.UUID,
        schema: type[T],
        task: str,
        user_input: str,
        document_id: uuid.UUID | None = None,
        request_id: uuid.UUID | None = None,
        max_tokens: int | None = None,
        on_success: Callable[[StructuredResult[T]], Awaitable[None]] | None = None,
    ) -> StructuredResult[T]:
        try:
            result = await self.completions.complete(
                task=task, user_input=user_input, schema=schema, max_tokens=max_tokens
            )
        except AIError as exc:
            self.session.add(
                AIExtraction(
                    organization_id=organization_id,
                    document_id=document_id,
                    request_id=request_id,
                    kind=kind,
                    status=ExtractionStatus.FAILED,
                    provider=self.provider.name,
                    model=self.provider.model,
                    prompt_version=PROMPT_VERSION,
                    error=f"{exc.code}: {exc.message}"[:4000],
                )
            )
            await self.session.flush()
            raise

        self.session.add(
            AIExtraction(
                organization_id=organization_id,
                document_id=document_id,
                request_id=request_id,
                kind=kind,
                status=ExtractionStatus.SUCCEEDED,
                provider=result.provider,
                model=result.model,
                prompt_version=result.prompt_version,
                input_tokens=result.usage.input_tokens,
                output_tokens=result.usage.output_tokens,
                latency_ms=result.latency_ms,
                attempts=result.attempts,
                result=result.data.model_dump(mode="json"),
                raw_text=result.raw_text[:20_000],
            )
        )
        await self.session.flush()
        if on_success is not None:
            await on_success(result)
        return result

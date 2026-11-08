"""FastAPI application factory."""

from __future__ import annotations

import logging
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from typing import Any

import redis.asyncio as aioredis
from fastapi import APIRouter, FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from sqlalchemy import text

from app.api.router import api_v1_router
from app.core.config import Settings, get_settings
from app.core.exceptions import register_exception_handlers
from app.core.logging import configure_logging
from app.core.request_context import RequestIDMiddleware
from app.database import registry  # noqa: F401  - every ORM model must be known before mappers configure
from app.database.session import dispose_engine, get_sessionmaker

logger = logging.getLogger(__name__)


def _health_router(settings: Settings) -> APIRouter:
    router = APIRouter(tags=["health"])

    @router.get("/health", summary="Liveness probe")
    async def health() -> dict[str, str]:
        return {"status": "ok", "service": settings.app_name, "version": settings.app_version}

    @router.get("/health/ready", summary="Readiness probe (database + redis)")
    async def ready() -> JSONResponse:
        checks: dict[str, Any] = {}
        healthy = True
        try:
            async with get_sessionmaker()() as session:
                await session.execute(text("SELECT 1"))
            checks["database"] = "ok"
        except Exception as exc:
            logger.warning("Readiness: database check failed: %s", exc)
            checks["database"] = "error"
            healthy = False
        try:
            client = aioredis.from_url(  # type: ignore[no-untyped-call]
                settings.redis_dsn, socket_connect_timeout=2, socket_timeout=2
            )
            try:
                await client.ping()
            finally:
                await client.aclose()
            checks["redis"] = "ok"
        except Exception as exc:
            logger.warning("Readiness: redis check failed: %s", exc)
            checks["redis"] = "error"
            healthy = False
        return JSONResponse(
            status_code=200 if healthy else 503,
            content={"status": "ok" if healthy else "degraded", "checks": checks},
        )

    return router


def create_app(settings: Settings | None = None) -> FastAPI:
    settings = settings or get_settings()
    configure_logging(settings)

    @asynccontextmanager
    async def lifespan(_: FastAPI) -> AsyncIterator[None]:
        logger.info("Starting %s (%s)", settings.app_name, settings.app_env)
        yield
        await dispose_engine()

    show_docs = not settings.is_production
    app = FastAPI(
        title=settings.app_name,
        version=settings.app_version,
        description=(
            "AI-assisted purchase, expense and vendor-onboarding workflows with human approval."
        ),
        lifespan=lifespan,
        docs_url="/api/docs" if show_docs else None,
        redoc_url=None,
        openapi_url="/api/openapi.json" if show_docs else None,
    )

    app.add_middleware(RequestIDMiddleware)
    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origin_list,
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
        expose_headers=["X-Request-ID"],
    )
    register_exception_handlers(app)

    app.include_router(_health_router(settings), prefix="/api")
    app.include_router(api_v1_router, prefix=settings.api_v1_prefix)
    return app


app = create_app()

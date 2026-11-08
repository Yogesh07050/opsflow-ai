"""Run async application code inside synchronous Celery tasks.

Each task invocation gets its own event loop and a NullPool engine, so connections never
leak across loops or forked worker processes.
"""

from __future__ import annotations

import asyncio
from collections.abc import AsyncIterator, Awaitable, Callable
from contextlib import asynccontextmanager

from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine
from sqlalchemy.pool import NullPool

from app.core.config import get_settings


@asynccontextmanager
async def task_session() -> AsyncIterator[AsyncSession]:
    settings = get_settings()
    engine = create_async_engine(settings.sqlalchemy_database_url, poolclass=NullPool)
    maker = async_sessionmaker(engine, expire_on_commit=False)
    try:
        async with maker() as session:
            yield session
    finally:
        await engine.dispose()


def run_async[T](fn: Callable[[AsyncSession], Awaitable[T]]) -> T:
    async def _runner() -> T:
        async with task_session() as session:
            return await fn(session)

    return asyncio.run(_runner())

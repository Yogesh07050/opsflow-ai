"""Shared fixtures.

* The test environment is configured *before* any application import.
* A dedicated PostgreSQL database is (re)built from the Alembic migrations once per
  session, so the migrations are exercised on every run.
* Each test runs inside a connection-level transaction that is rolled back, with the
  application's commits turned into savepoints.
"""

from __future__ import annotations

import os
import subprocess
import sys
from collections.abc import AsyncIterator, Callable
from pathlib import Path

import asyncpg
import httpx
import pytest
import pytest_asyncio
from httpx import ASGITransport
from sqlalchemy import text
from sqlalchemy.engine import make_url
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession, create_async_engine

BACKEND_DIR = Path(__file__).resolve().parents[1]

# ── Environment (must precede app imports) ───────────────────────────────────
os.environ["APP_ENV"] = "test"
os.environ.setdefault("SECRET_KEY", "test-secret-key-0123456789-abcdefghijklmnopqrstuvwxyz")
os.environ["ARGON2_TIME_COST"] = "1"
os.environ["ARGON2_MEMORY_COST"] = "8192"
os.environ["ARGON2_PARALLELISM"] = "1"
os.environ["COOKIE_SECURE"] = "false"
os.environ["SMTP_HOST"] = ""  # no sandbox relay in tests: e-mails are recorded as skipped
os.environ["RATE_LIMIT_ENABLED"] = "false"  # the suite signs in far more often than a human

from app.core.config import get_settings  # noqa: E402

TEST_DATABASE_URL = get_settings().sqlalchemy_test_database_url
# Point the application (and the Alembic subprocess) at the test database.
os.environ["DATABASE_URL"] = TEST_DATABASE_URL
get_settings.cache_clear()

import app.database.registry  # noqa: E402  - all mappers must be known before any model is used
from app.database.session import get_db  # noqa: E402
from app.main import create_app  # noqa: E402

API = get_settings().api_v1_prefix


# ── Database helpers ─────────────────────────────────────────────────────────
async def ensure_database_exists(url: str) -> None:
    parsed = make_url(url)
    conn = await asyncpg.connect(
        user=parsed.username,
        password=parsed.password,
        host=parsed.host,
        port=parsed.port,
        database="postgres",
    )
    try:
        exists = await conn.fetchval(
            "SELECT 1 FROM pg_database WHERE datname = $1", parsed.database
        )
        if not exists:
            await conn.execute(f'CREATE DATABASE "{parsed.database}"')
    finally:
        await conn.close()


async def reset_schema(url: str) -> None:
    engine = create_async_engine(url, isolation_level="AUTOCOMMIT")
    try:
        async with engine.connect() as conn:
            await conn.execute(text("DROP SCHEMA public CASCADE"))
            await conn.execute(text("CREATE SCHEMA public"))
    finally:
        await engine.dispose()


def run_alembic(*args: str, url: str) -> subprocess.CompletedProcess[str]:
    env = {**os.environ, "DATABASE_URL": url}
    return subprocess.run(  # noqa: S603 - fixed argv, test helper
        [sys.executable, "-m", "alembic", *args],
        cwd=BACKEND_DIR,
        env=env,
        check=True,
        capture_output=True,
        text=True,
    )


# ── Session-scoped fixtures ──────────────────────────────────────────────────
@pytest_asyncio.fixture(scope="session", autouse=True)
async def _prepare_database() -> None:
    await ensure_database_exists(TEST_DATABASE_URL)
    await reset_schema(TEST_DATABASE_URL)
    run_alembic("upgrade", "head", url=TEST_DATABASE_URL)


@pytest_asyncio.fixture(scope="session")
async def engine(_prepare_database: None) -> AsyncIterator[AsyncEngine]:
    engine = create_async_engine(TEST_DATABASE_URL, pool_pre_ping=True)
    yield engine
    await engine.dispose()


# ── Per-test fixtures ────────────────────────────────────────────────────────
@pytest_asyncio.fixture
async def db_session(engine: AsyncEngine) -> AsyncIterator[AsyncSession]:
    async with engine.connect() as connection:
        transaction = await connection.begin()
        session = AsyncSession(
            bind=connection, join_transaction_mode="create_savepoint", expire_on_commit=False
        )
        try:
            yield session
        finally:
            await session.close()
            await transaction.rollback()


@pytest.fixture
def app(db_session: AsyncSession):  # type: ignore[no-untyped-def]
    application = create_app()

    async def _override_get_db() -> AsyncIterator[AsyncSession]:
        yield db_session

    application.dependency_overrides[get_db] = _override_get_db
    return application


@pytest_asyncio.fixture
async def client(app) -> AsyncIterator[httpx.AsyncClient]:  # type: ignore[no-untyped-def]
    async with httpx.AsyncClient(
        transport=ASGITransport(app=app), base_url="http://testserver"
    ) as c:
        yield c


@pytest.fixture(autouse=True)
def fake_ai():  # type: ignore[no-untyped-def]
    """Every test talks to a scripted provider; nothing reaches a real LLM."""
    from app.modules.ai.providers import set_provider_override
    from tests.fakes import ScriptedAIProvider

    provider = ScriptedAIProvider()
    set_provider_override(provider)
    yield provider
    set_provider_override(None)


@pytest.fixture(autouse=True)
def memory_storage():  # type: ignore[no-untyped-def]
    """Fresh in-memory object storage per test."""
    from app.modules.documents.storage import MemoryStorage, set_storage

    storage = MemoryStorage()
    set_storage(storage)
    yield storage
    set_storage(None)


@pytest_asyncio.fixture
async def client_factory(app) -> AsyncIterator[Callable[[], httpx.AsyncClient]]:  # type: ignore[no-untyped-def]
    """Independent clients (separate cookie jars) for multi-user flows."""
    created: list[httpx.AsyncClient] = []

    def _make() -> httpx.AsyncClient:
        c = httpx.AsyncClient(transport=ASGITransport(app=app), base_url="http://testserver")
        created.append(c)
        return c

    yield _make
    for c in created:
        await c.aclose()

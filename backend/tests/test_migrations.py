"""Migrations must apply from scratch, roll back cleanly and match the ORM models."""

from __future__ import annotations

from alembic.autogenerate import compare_metadata
from alembic.migration import MigrationContext
from sqlalchemy import inspect, text
from sqlalchemy.engine import Connection, make_url
from sqlalchemy.ext.asyncio import create_async_engine

from app.database.registry import Base
from tests.conftest import TEST_DATABASE_URL, ensure_database_exists, reset_schema, run_alembic

_url = make_url(TEST_DATABASE_URL)
# render_as_string(hide_password=False): str(URL) masks the password with "***".
MIGRATION_DB_URL = _url.set(database=f"{_url.database}_migrations").render_as_string(
    hide_password=False
)


def _table_names(sync_conn: Connection) -> set[str]:
    return set(inspect(sync_conn).get_table_names())


def _model_diff(sync_conn: Connection) -> list[object]:
    ctx = MigrationContext.configure(
        sync_conn, opts={"compare_type": True, "compare_server_default": False}
    )
    return compare_metadata(ctx, Base.metadata)


async def test_upgrade_downgrade_round_trip_and_models_match() -> None:
    await ensure_database_exists(MIGRATION_DB_URL)
    await reset_schema(MIGRATION_DB_URL)

    run_alembic("upgrade", "head", url=MIGRATION_DB_URL)
    engine = create_async_engine(MIGRATION_DB_URL)
    try:
        async with engine.connect() as conn:
            tables = await conn.run_sync(_table_names)
            assert {
                "users",
                "organizations",
                "organization_members",
                "organization_invitations",
                "refresh_tokens",
                "audit_logs",
            } <= tables
            version = (
                await conn.execute(text("SELECT version_num FROM alembic_version"))
            ).scalar_one()
            assert version

            # The models and the migrated schema must agree (no pending autogenerate diff).
            diff = await conn.run_sync(_model_diff)
            assert diff == [], f"models and migrations have drifted: {diff}"

        run_alembic("downgrade", "base", url=MIGRATION_DB_URL)
        async with engine.connect() as conn:
            tables = await conn.run_sync(_table_names)
            assert tables <= {"alembic_version"}

        run_alembic("upgrade", "head", url=MIGRATION_DB_URL)
        async with engine.connect() as conn:
            tables = await conn.run_sync(_table_names)
            assert "users" in tables
    finally:
        await engine.dispose()

"""Settings behave with the URL shapes managed hosting providers hand out."""

from __future__ import annotations

from app.core.config import Settings, normalize_database_url, normalize_redis_url

SECRET = "x" * 40


def test_database_url_shapes_are_normalised_for_asyncpg() -> None:
    assert (
        normalize_database_url("postgres://u:p@host:5432/db")
        == "postgresql+asyncpg://u:p@host:5432/db"
    )
    assert (
        normalize_database_url("postgresql://u:p@host/db?sslmode=require")
        == "postgresql+asyncpg://u:p@host/db?ssl=require"
    )
    assert (
        normalize_database_url("postgresql://u:p@host/db?sslmode=disable")
        == "postgresql+asyncpg://u:p@host/db"
    )
    assert (
        normalize_database_url("postgresql+asyncpg://u:p@host/db?ssl=require")
        == "postgresql+asyncpg://u:p@host/db?ssl=require"
    )


def test_redis_url_shapes() -> None:
    assert normalize_redis_url("redis://host:6379", database=0) == "redis://host:6379/0"
    assert normalize_redis_url("redis://host:6379/3", database=0) == "redis://host:6379/3"
    assert (
        normalize_redis_url("rediss://:pw@host:6380", database=0)
        == "rediss://:pw@host:6380/0?ssl_cert_reqs=required"
    )


def test_single_redis_url_drives_cache_broker_and_results() -> None:
    settings = Settings(
        secret_key=SECRET, redis_url="rediss://:pw@redis.example:6380", _env_file=None
    )
    assert settings.redis_dsn == "rediss://:pw@redis.example:6380/0?ssl_cert_reqs=required"
    assert settings.celery_broker_dsn == settings.redis_dsn
    assert settings.celery_result_backend_dsn == settings.redis_dsn

    local = Settings(secret_key=SECRET, redis_host="cache", redis_port=6390, _env_file=None)
    assert local.redis_dsn == "redis://cache:6390/0"
    assert local.celery_broker_dsn == "redis://cache:6390/1"
    assert local.celery_result_backend_dsn == "redis://cache:6390/2"


def test_frontend_url_is_always_an_allowed_origin() -> None:
    settings = Settings(
        secret_key=SECRET,
        frontend_url="https://opsflow.example.com/",
        cors_origins="http://localhost:5180",
        _env_file=None,
    )
    assert settings.cors_origin_list == ["http://localhost:5180", "https://opsflow.example.com"]


def test_database_url_override_is_normalised() -> None:
    settings = Settings(
        secret_key=SECRET,
        database_url="postgres://u:p@db.render.com/opsflow?sslmode=require",
        _env_file=None,
    )
    assert (
        settings.sqlalchemy_database_url
        == "postgresql+asyncpg://u:p@db.render.com/opsflow?ssl=require"
    )
